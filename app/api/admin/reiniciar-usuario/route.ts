import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { crearClienteServicio } from '@/lib/supabase/servicio';

const BUCKET_DOCS = 'documentos-verificacion';
const BUCKET_FOTOS = 'fotos-perfil';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Servicio = ReturnType<typeof crearClienteServicio>;

/** Lista todos los archivos de una carpeta del Storage, entrando en subcarpetas (ej. <id>/didit). */
async function listarArchivos(servicio: Servicio, bucket: string, carpeta: string, nivel = 0): Promise<string[]> {
  const { data } = await servicio.storage.from(bucket).list(carpeta, { limit: 1000 });
  const rutas: string[] = [];
  for (const it of data ?? []) {
    const ruta = `${carpeta}/${it.name}`;
    if (it.id === null) {
      if (nivel < 3) rutas.push(...(await listarArchivos(servicio, bucket, ruta, nivel + 1)));
    } else {
      rutas.push(ruta);
    }
  }
  return rutas;
}

/** Borra la carpeta de una persona. Devuelve un texto de aviso si algo falló, o null si todo salió bien. */
async function borrarCarpeta(servicio: Servicio, bucket: string, carpeta: string): Promise<string | null> {
  try {
    const rutas = await listarArchivos(servicio, bucket, carpeta);
    for (let i = 0; i < rutas.length; i += 100) {
      const { error } = await servicio.storage.from(bucket).remove(rutas.slice(i, i + 100));
      if (error) return `${bucket}: ${error.message}`;
    }
    return null;
  } catch (e: any) {
    return `${bucket}: ${e?.message ?? 'error desconocido'}`;
  }
}

export async function POST(req: Request) {
  // 1) Solo administradores (misma comprobación que /api/admin/verificacion).
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.json({ ok: false, error: 'Sin sesión' }, { status: 401 });
  const adminId = userData.user.id;

  const { data: yo } = await supabase.from('perfiles').select('es_admin').eq('id', adminId).single();
  if (!yo?.es_admin) return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 403 });

  let body: { perfilId?: string; accion?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Solicitud inválida' }, { status: 400 });
  }

  const perfilId = body.perfilId;
  const accion = body.accion;
  if (!perfilId || !UUID.test(perfilId) || (accion !== 'reiniciar' && accion !== 'eliminar')) {
    return NextResponse.json({ ok: false, error: 'Datos incompletos' }, { status: 400 });
  }
  if (perfilId === adminId) {
    return NextResponse.json({ ok: false, error: 'No puedes hacerlo sobre tu propia cuenta.' }, { status: 400 });
  }

  const servicio = crearClienteServicio();

  const { data: objetivo } = await servicio
    .from('perfiles')
    .select('id, es_admin, plan_prueba_inicio')
    .eq('id', perfilId)
    .maybeSingle();
  if (!objetivo) return NextResponse.json({ ok: false, error: 'No se encontró el perfil.' }, { status: 404 });
  if (objetivo.es_admin) {
    return NextResponse.json({ ok: false, error: 'No se puede hacer esto sobre una cuenta de administrador.' }, { status: 403 });
  }

  const avisos: string[] = [];

  // Sesiones de Didit de esta persona (para limpiar sus eventos).
  const { data: verifs } = await servicio
    .from('verificaciones_identidad')
    .select('didit_session_id')
    .eq('perfil_id', perfilId);
  const sesiones = (verifs ?? []).map((v: any) => v.didit_session_id).filter((s: unknown): s is string => !!s);

  // ───────── Reiniciar: la cuenta se queda, la verificación vuelve a empezar ─────────
  if (accion === 'reiniciar') {
    const cambios: Record<string, unknown> = { estado_verificacion: 'pendiente', verificacion_notificada: false };
    // Si ya tenía la prueba VIP, se quita para que se otorgue de nuevo al aprobarse otra vez.
    if (objetivo.plan_prueba_inicio) {
      Object.assign(cambios, { plan: 'basico', plan_prueba_inicio: null, plan_prueba_fin: null, plan_vence_en: null });
    }
    const { error: errPerfil } = await servicio.from('perfiles').update(cambios).eq('id', perfilId);
    if (errPerfil) {
      return NextResponse.json({ ok: false, error: `No se pudo reiniciar el perfil: ${errPerfil.message}` }, { status: 500 });
    }

    if (sesiones.length > 0) {
      const { error } = await servicio.from('didit_eventos').delete().in('session_id', sesiones);
      if (error) avisos.push(`didit_eventos: ${error.message}`);
    }

    const { error: errDel } = await servicio.from('verificaciones_identidad').delete().eq('perfil_id', perfilId);
    if (errDel) {
      return NextResponse.json({ ok: false, error: `No se pudieron borrar los datos de verificación: ${errDel.message}` }, { status: 500 });
    }

    const avisoStorage = await borrarCarpeta(servicio, BUCKET_DOCS, perfilId);
    if (avisoStorage) avisos.push(`No se pudieron borrar algunos archivos (${avisoStorage})`);

    // Fila vacía para que la persona vea "Continuar verificación" en /pendiente.
    const { error: errNueva } = await servicio
      .from('verificaciones_identidad')
      .insert({ perfil_id: perfilId, proveedor: 'didit', didit_estado: 'Not Started' });
    if (errNueva) avisos.push(`No se pudo preparar la nueva verificación: ${errNueva.message}`);

    return NextResponse.json({ ok: true, accion, avisos });
  }

  // ───────── Eliminar: se borra la cuenta completa y todo lo ligado a ella ─────────
  if (sesiones.length > 0) {
    await servicio.from('didit_eventos').delete().in('session_id', sesiones);
  }

  // Vínculos que no se borran en cascada y bloquearían el borrado del perfil.
  const { error: e1 } = await servicio
    .from('calificaciones_citas')
    .delete()
    .or(`calificado_a.eq.${perfilId},calificado_por.eq.${perfilId}`);
  if (e1) return NextResponse.json({ ok: false, error: `No se pudieron limpiar las calificaciones: ${e1.message}` }, { status: 500 });

  for (const columna of ['cancelado_por', 'en_emergencia_por', 'extension_propuesta_por']) {
    const { error } = await servicio.from('citas').update({ [columna]: null }).eq(columna, perfilId);
    if (error) {
      return NextResponse.json({ ok: false, error: `No se pudo limpiar citas.${columna}: ${error.message}` }, { status: 500 });
    }
  }

  // El resto (chats, citas, solicitudes, pagos, reseñas, favoritos, contactos, etc.) se borra en cascada.
  const { error: errPerfil } = await servicio.from('perfiles').delete().eq('id', perfilId);
  if (errPerfil) {
    return NextResponse.json({ ok: false, error: `No se pudo borrar el perfil: ${errPerfil.message}` }, { status: 500 });
  }

  for (const bucket of [BUCKET_DOCS, BUCKET_FOTOS]) {
    const aviso = await borrarCarpeta(servicio, bucket, perfilId);
    if (aviso) avisos.push(`No se pudieron borrar algunos archivos (${aviso})`);
  }

  const { error: errAuth } = await servicio.auth.admin.deleteUser(perfilId);
  if (errAuth) {
    return NextResponse.json(
      { ok: false, error: `Se borraron sus datos, pero no su acceso (correo): ${errAuth.message}` },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, accion, avisos });
}