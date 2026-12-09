import { NextResponse, after } from 'next/server';
import { crearClienteServicio } from '@/lib/supabase/servicio';
import { validarFirmaDidit, obtenerDecisionDidit } from '@/lib/didit/cliente';
import { enviarCorreo, htmlAprobado } from '@/lib/email/verificacion';

// El trabajo posterior a la respuesta (fotos, aprobación, correo) puede tardar unos segundos.
export const maxDuration = 30;

type Servicio = ReturnType<typeof crearClienteServicio>;

const BUCKET = 'documentos-verificacion';
const ESTADOS_FINALES = ['Approved', 'Declined', 'In Review'];

/** Junta las advertencias de cada módulo (ID, liveness, face match) como textos cortos. */
function reunirMotivos(decision: any): string[] {
  const motivos: string[] = [];
  const grupos = ['id_verifications', 'liveness_checks', 'face_matches'];
  for (const g of grupos) {
    for (const item of decision?.[g] ?? []) {
      if (item?.status && item.status !== 'Approved') {
        motivos.push(`${g.replace(/_/g, ' ')}: ${item.status}`);
      }
      for (const w of item?.warnings ?? []) {
        if (typeof w === 'string') motivos.push(w);
        else motivos.push(String(w?.short_description ?? w?.risk ?? JSON.stringify(w)).slice(0, 160));
      }
    }
  }
  return Array.from(new Set(motivos)).slice(0, 12);
}

function edadDesde(fechaIso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fechaIso);
  if (!m) return null;
  const [y, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const hoy = new Date();
  let edad = hoy.getFullYear() - y;
  if (hoy.getMonth() + 1 < mes || (hoy.getMonth() + 1 === mes && hoy.getDate() < d)) edad--;
  return edad;
}

function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Palabras que no cuentan al comparar nombres (por ejemplo "María Pérez de López").
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);

function palabrasDeNombre(s: string): Set<string> {
  return new Set(normalizar(s).split(' ').filter((t) => t && !PARTICULAS.has(t)));
}

/** El nombre completo registrado y el del documento deben tener exactamente las mismas palabras. */
function nombresCoinciden(registrado: string, documento: string): boolean {
  const a = palabrasDeNombre(registrado);
  const b = palabrasDeNombre(documento);
  if (a.size === 0 || b.size === 0) return false;
  for (const t of a) if (!b.has(t)) return false;
  for (const t of b) if (!a.has(t)) return false;
  return true;
}

function fechaValida(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const f = v.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : null;
}

function limpiarNumero(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const n = v.replace(/[^A-Za-z0-9-]/g, '');
  return n.length > 0 ? n : null;
}

/** Descarga una imagen (enlace temporal de Didit) y la guarda en el Storage privado de Vela. */
async function guardarImagen(
  servicio: Servicio,
  perfilId: string,
  sessionId: string,
  nombre: string,
  url: unknown,
): Promise<string | null> {
  if (typeof url !== 'string' || !url.startsWith('http')) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const tipo = res.headers.get('content-type') ?? 'image/jpeg';
    if (!tipo.startsWith('image/')) return null;
    const ext = tipo.includes('png') ? 'png' : 'jpg';
    const buf = Buffer.from(await res.arrayBuffer());
    const path = `${perfilId}/didit/${sessionId}-${nombre}.${ext}`;
    const { error } = await servicio.storage.from(BUCKET).upload(path, buf, { contentType: tipo, upsert: true });
    if (error) {
      console.error(`Didit: no se pudo guardar la imagen ${nombre}:`, error.message);
      return null;
    }
    return path;
  } catch (e: any) {
    console.error(`Didit: error descargando la imagen ${nombre}:`, e?.message);
    return null;
  }
}

/** ¿Ya hay otra cuenta APROBADA con este mismo documento? */
async function documentoYaUsado(servicio: Servicio, perfilId: string, numeros: string[]): Promise<boolean> {
  if (numeros.length === 0) return false;
  const [a, b] = await Promise.all([
    servicio.from('verificaciones_identidad').select('perfil_id').neq('perfil_id', perfilId).in('doc_numero', numeros),
    servicio.from('verificaciones_identidad').select('perfil_id').neq('perfil_id', perfilId).in('doc_numero_personal', numeros),
  ]);
  const ids = Array.from(new Set([...(a.data ?? []), ...(b.data ?? [])].map((r: any) => r.perfil_id)));
  if (ids.length === 0) return false;
  const { data } = await servicio
    .from('perfiles')
    .select('id')
    .in('id', ids)
    .eq('estado_verificacion', 'aprobado')
    .limit(1);
  return (data?.length ?? 0) > 0;
}

async function procesarEvento(evento: any) {
  const servicio = crearClienteServicio();
  const sessionId: string = evento.session_id;
  const estado: string = evento.status;
  // En sandbox los documentos son de prueba. Por defecto ahí no se cruzan los datos, pero con
  // DIDIT_VALIDAR_EN_SANDBOX=true se aplican las mismas reglas que en producción (sin gastar crédito).
  const sandbox = ['sandbox', 'test'].includes(String(evento.environment ?? '').toLowerCase());
  const esPrueba = sandbox && process.env.DIDIT_VALIDAR_EN_SANDBOX !== 'true';

  // 1) Localiza la solicitud por session_id (o por vendor_data = id del perfil).
  let { data: verif } = await servicio
    .from('verificaciones_identidad')
    .select('id, perfil_id')
    .eq('didit_session_id', sessionId)
    .maybeSingle();

  if (!verif && typeof evento.vendor_data === 'string') {
    const { data: creada } = await servicio
      .from('verificaciones_identidad')
      .insert({ perfil_id: evento.vendor_data, proveedor: 'didit', didit_session_id: sessionId })
      .select('id, perfil_id')
      .single();
    verif = creada ?? null;
  }
  if (!verif) return;

  // 2) Decisión completa (trae los datos del documento y los enlaces a las imágenes).
  let decision = evento.decision ?? null;
  if (ESTADOS_FINALES.includes(estado)) {
    try {
      const completa = await obtenerDecisionDidit(sessionId);
      if (completa) decision = completa;
    } catch (e: any) {
      console.error('Didit: no se pudo obtener la decisión completa:', e?.message);
    }
  }
  const motivos = decision ? reunirMotivos(decision) : [];

  const campos: Record<string, unknown> = { didit_estado: estado, didit_motivos: motivos };
  if (decision) campos.didit_decision = decision;

  // 3) Datos del documento + fotos guardadas en Storage.
  let nombreDoc: string | null = null;
  let fechaDoc: string | null = null;
  let numeros: string[] = [];

  if (ESTADOS_FINALES.includes(estado) && decision) {
    const idv = decision?.id_verifications?.[0] ?? {};
    const liv = decision?.liveness_checks?.[0] ?? {};

    nombreDoc =
      (typeof idv.full_name === 'string' && idv.full_name) ||
      [idv.first_name, idv.last_name].filter(Boolean).join(' ') ||
      null;
    fechaDoc = fechaValida(idv.date_of_birth);
    const numero = limpiarNumero(idv.document_number);
    const numeroPersonal = limpiarNumero(idv.personal_number);
    numeros = [numero, numeroPersonal].filter((n): n is string => !!n);

    campos.doc_nombre = nombreDoc;
    campos.doc_fecha_nacimiento = fechaDoc;
    campos.doc_numero = numero;
    campos.doc_numero_personal = numeroPersonal;
    campos.doc_tipo = typeof idv.document_type === 'string' ? idv.document_type : null;
    campos.doc_vence = fechaValida(idv.expiration_date);

    const [frente, reverso, retrato, selfie] = await Promise.all([
      guardarImagen(servicio, verif.perfil_id, sessionId, 'frente', idv.front_image),
      guardarImagen(servicio, verif.perfil_id, sessionId, 'reverso', idv.back_image),
      guardarImagen(servicio, verif.perfil_id, sessionId, 'retrato', idv.portrait_image),
      guardarImagen(servicio, verif.perfil_id, sessionId, 'selfie', liv.reference_image),
    ]);
    if (frente) campos.documento_url = frente;
    if (reverso) campos.doc_reverso_url = reverso;
    if (retrato) campos.doc_retrato_url = retrato;
    if (selfie) campos.selfie_url = selfie;
  }

  const { error: errVerif } = await servicio.from('verificaciones_identidad').update(campos).eq('id', verif.id);
  if (errVerif) {
    console.error('Didit: no se pudo guardar la verificación:', errVerif.message);
    return;
  }

  // 4) Aprobación automática, solo si Didit aprobó y pasan las reglas propias de Vela.
  if (estado === 'Approved') {
    const { data: perfil } = await servicio
      .from('perfiles')
      .select('id, alias, primer_nombre, nombre_completo, correo, estado_verificacion, fecha_nacimiento')
      .eq('id', verif.perfil_id)
      .single();

    if (perfil && perfil.estado_verificacion === 'pendiente') {
      const bloqueos: string[] = [];

      if (fechaDoc) {
        const edad = edadDesde(fechaDoc);
        if (edad !== null && edad < 18) bloqueos.push('Según el documento, la persona es menor de 18 años.');
      }

      if (!esPrueba) {
        if (!fechaDoc) {
          bloqueos.push('No se pudo leer la fecha de nacimiento del documento.');
        } else if (perfil.fecha_nacimiento && fechaDoc !== String(perfil.fecha_nacimiento).slice(0, 10)) {
          bloqueos.push('La fecha de nacimiento del documento no coincide con la registrada.');
        }

        if (!nombreDoc) {
          bloqueos.push('No se pudo leer el nombre del documento.');
        } else if (!nombresCoinciden(perfil.nombre_completo ?? '', nombreDoc)) {
          bloqueos.push(
            `El nombre completo del documento ("${nombreDoc}") no coincide con el registrado ("${perfil.nombre_completo ?? ''}").`,
          );
        }

        if (await documentoYaUsado(servicio, perfil.id, numeros)) {
          bloqueos.push('Este documento ya está asociado a otra cuenta aprobada.');
        }
      }

      if (bloqueos.length > 0) {
        await servicio
          .from('verificaciones_identidad')
          .update({ didit_motivos: [...motivos, ...bloqueos] })
          .eq('id', verif.id);
      } else {
        const { data: aprobado, error: errAprob } = await servicio
          .from('perfiles')
          .update({ estado_verificacion: 'aprobado', verificacion_notificada: false })
          .eq('id', perfil.id)
          .eq('estado_verificacion', 'pendiente')
          .select('id');

        if (errAprob) {
          console.error('Didit: no se pudo aprobar el perfil:', errAprob.message);
        } else if (aprobado && aprobado.length > 0) {
          await servicio
            .from('verificaciones_identidad')
            .update({ revisado_en: new Date().toISOString() })
            .eq('id', verif.id);

          if (perfil.correo) {
            const base = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.myvelapp.com').replace(/\/$/, '');
            const r = await enviarCorreo(
              perfil.correo,
              'Vela: tu cuenta fue verificada',
              htmlAprobado(perfil.primer_nombre || perfil.nombre_completo || '', perfil.alias ?? '', `${base}/login`),
            );
            if (!r.enviado) console.error('Didit: no se pudo enviar el correo de aprobación:', r.error);
          }
        }
      }
    }
  }

  // 5) Registro del evento (idempotente: Didit reutiliza event_id en los reintentos).
  if (evento.event_id) {
    await servicio
      .from('didit_eventos')
      .upsert({ event_id: evento.event_id, session_id: sessionId, estado, cuerpo: evento }, { onConflict: 'event_id' });
  }
}

export async function POST(req: Request) {
  const cuerpoCrudo = await req.text();
  const firmaOk = validarFirmaDidit(
    cuerpoCrudo,
    req.headers.get('x-signature-v2'),
    req.headers.get('x-timestamp'),
  );
  if (!firmaOk) return NextResponse.json({ ok: false }, { status: 401 });

  let evento: any;
  try {
    evento = JSON.parse(cuerpoCrudo);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  // Solo nos interesan los cambios de estado; el resto se confirma sin hacer nada.
  if (evento.webhook_type !== 'status.updated') return NextResponse.json({ ok: true });

  // Se responde ya (Didit solo espera 5 s) y el resto se hace después.
  after(async () => {
    try {
      await procesarEvento(evento);
    } catch (e: any) {
      console.error('Didit: error procesando el evento:', e?.message);
    }
  });

  return NextResponse.json({ ok: true });
}