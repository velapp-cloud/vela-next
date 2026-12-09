'use client';

/**
 * app/admin/revision/page.tsx
 * Cola de verificación de identidad. Solo accesible para es_admin
 * (lo protege app/admin/layout.tsx).
 *
 * Muestra el género de la persona, a quién quiere conocer, las fotos guardadas, los datos que Didit leyó del
 * documento junto a lo que la persona registró, y el estado de Didit con sus motivos.
 *
 * Cada cuenta tiene dos acciones de limpieza (POST /api/admin/reiniciar-usuario):
 *  - Reiniciar verificación: borra datos y fotos de la verificación y la persona la repite con su misma cuenta.
 *  - Eliminar cuenta: borra la cuenta completa para que se registre de nuevo desde cero.
 * Además hay un buscador (correo, alias o nombre) para actuar sobre cuentas que ya no están pendientes.
 */
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { calcularEdad } from '@/lib/utils/edad';
import { IconoCerrar } from '@/components/iconos';

type DiditInfo = {
  sessionId: string;
  estado: string;
  motivos: string[];
};

type DatosDocumento = {
  nombre: string;
  nacimiento: string;
  numero: string;
  tipo: string;
  vence: string;
};

type Solicitud = {
  perfilId: string;
  alias: string;
  nombre: string;
  correo: string;
  telefono: string;
  rol: string;
  ciudad: string;
  edad: number | null;
  nacimientoRegistrado: string;
  genero: string;
  buscaGeneros: string[];
  creado: string;
  selfieUrl: string | null;
  documentoUrl: string | null;
  reversoUrl: string | null;
  retratoUrl: string | null;
  datosDoc: DatosDocumento | null;
  didit: DiditInfo | null;
  sinDocumentos: boolean;
};

type CuentaBuscada = {
  id: string;
  alias: string;
  nombre_completo: string;
  correo: string;
  estado_verificacion: string;
  es_admin: boolean;
};

const MOTIVOS_RAPIDOS = [
  'La foto del documento no se ve legible.',
  'La selfie no muestra tu documento junto a tu rostro.',
  'El nombre del documento no coincide con el que registraste.',
  'El documento está vencido o incompleto.',
  'No se ve tu rostro con claridad en la selfie.',
];

// Estados de Didit en los que la persona todavía no terminó su verificación.
const DIDIT_EN_CURSO = ['Not Started', 'In Progress', 'Awaiting User'];

function etiquetaGenero(g: string): string {
  if (g === 'mujer') return 'Mujer';
  if (g === 'hombre') return 'Hombre';
  if (g === 'otro') return 'Otro';
  return '—';
}

function etiquetaBusca(lista: string[]): string {
  if (!lista || lista.length === 0) return '—';
  if (lista.length >= 3) return 'Todos';
  return lista.map((g) => (g === 'mujer' ? 'Mujeres' : g === 'hombre' ? 'Hombres' : 'Otros')).join(', ');
}

function etiquetaDidit(estado: string): string {
  switch (estado) {
    case 'Approved': return 'Aprobada por Didit';
    case 'Declined': return 'Rechazada por Didit';
    case 'In Review': return 'En revisión en Didit';
    case 'Abandoned': return 'Abandonada';
    case 'Expired': return 'Expirada';
    case 'Not Started': return 'Sin iniciar';
    case 'In Progress': return 'En curso';
    case 'Awaiting User': return 'Esperando a la persona';
    default: return estado;
  }
}

export default function RevisionAdmin() {
  const router = useRouter();
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    const supabase = createClient();

    const { data: perfiles, error: errPerfiles } = await supabase
      .from('perfiles')
      .select('id, alias, nombre_completo, correo, telefono, rol, ciudad, fecha_nacimiento, genero, busca_generos, creado_en')
      .eq('estado_verificacion', 'pendiente')
      .eq('registro_completo', true)
      .order('creado_en', { ascending: true });

    if (errPerfiles) {
      setError(`No se pudieron cargar las solicitudes: ${errPerfiles.message}`);
      setCargando(false);
      return;
    }

    const lista = perfiles ?? [];
    if (lista.length === 0) {
      setSolicitudes([]);
      setCargando(false);
      return;
    }

    const ids = lista.map((p: any) => p.id);
    const { data: verifs, error: errVerifs } = await supabase
      .from('verificaciones_identidad')
      .select(
        'perfil_id, selfie_url, documento_url, doc_reverso_url, doc_retrato_url, proveedor, didit_session_id, didit_estado, didit_motivos, doc_nombre, doc_fecha_nacimiento, doc_numero, doc_numero_personal, doc_tipo, doc_vence, creado_en',
      )
      .in('perfil_id', ids)
      .order('creado_en', { ascending: false });

    if (errVerifs) {
      setError(`No se pudieron cargar los documentos: ${errVerifs.message}`);
    }

    const ultimaPorPerfil: Record<string, any> = {};
    (verifs ?? []).forEach((v: any) => {
      if (!ultimaPorPerfil[v.perfil_id]) ultimaPorPerfil[v.perfil_id] = v;
    });

    async function firmar(path: string | null): Promise<string | null> {
      if (!path) return null;
      const { data } = await supabase.storage.from('documentos-verificacion').createSignedUrl(path, 3600);
      return data?.signedUrl ?? null;
    }

    const resultado: Solicitud[] = await Promise.all(
      lista.map(async (p: any) => {
        const v = ultimaPorPerfil[p.id];
        const didit: DiditInfo | null = v?.didit_session_id
          ? {
              sessionId: v.didit_session_id,
              estado: v.didit_estado ?? 'Not Started',
              motivos: v.didit_motivos ?? [],
            }
          : null;
        const hayDatosDoc = !!(v?.doc_nombre || v?.doc_numero || v?.doc_numero_personal || v?.doc_fecha_nacimiento);
        const datosDoc: DatosDocumento | null = hayDatosDoc
          ? {
              nombre: v.doc_nombre ?? '',
              nacimiento: v.doc_fecha_nacimiento ?? '',
              numero: v.doc_numero ?? v.doc_numero_personal ?? '',
              tipo: v.doc_tipo ?? '',
              vence: v.doc_vence ?? '',
            }
          : null;
        const [selfieUrl, documentoUrl, reversoUrl, retratoUrl] = await Promise.all([
          firmar(v?.selfie_url ?? null),
          firmar(v?.documento_url ?? null),
          firmar(v?.doc_reverso_url ?? null),
          firmar(v?.doc_retrato_url ?? null),
        ]);
        return {
          perfilId: p.id,
          alias: p.alias ?? '',
          nombre: p.nombre_completo ?? '',
          correo: p.correo ?? '',
          telefono: p.telefono ?? '',
          rol: p.rol ?? '',
          ciudad: p.ciudad ?? '',
          edad: calcularEdad(p.fecha_nacimiento),
          nacimientoRegistrado: p.fecha_nacimiento ? String(p.fecha_nacimiento).slice(0, 10) : '',
          genero: p.genero ?? '',
          buscaGeneros: p.busca_generos ?? [],
          creado: p.creado_en,
          selfieUrl,
          documentoUrl,
          reversoUrl,
          retratoUrl,
          datosDoc,
          didit,
          sinDocumentos: !v || (!v.selfie_url && !v.documento_url && !v.didit_session_id),
        };
      }),
    );

    setSolicitudes(resultado);
    setCargando(false);
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  async function cerrarSesion() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace('/login');
  }

  function alResolver(perfilId: string, mensaje: string) {
    setSolicitudes((prev) => prev.filter((s) => s.perfilId !== perfilId));
    setAviso(mensaje);
  }

  /** Después de reiniciar o eliminar una cuenta: se muestra el aviso y se vuelve a cargar la cola. */
  function alGestionar(mensaje: string) {
    setAviso(mensaje);
    cargar();
  }

  return (
    <main className="flex-1 px-6 py-8 max-w-4xl mx-auto w-full">
      <div className="flex flex-wrap items-center justify-between mb-7 gap-3">
        <div>
          <h1 className="font-serif italic text-3xl text-vela-public">Vela · Revisión</h1>
          <p className="text-sm text-vela-text-faint mt-1">Verificación de identidad pendiente</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={cargar}
            className="h-11 px-5 rounded-full bg-vela-surface-2 border border-vela-line text-sm font-bold text-vela-text flex items-center justify-center"
          >
            Actualizar
          </button>
          <button
            onClick={cerrarSesion}
            className="h-11 px-5 rounded-full bg-vela-surface-2 border border-vela-line text-sm font-bold text-vela-text flex items-center justify-center"
          >
            Cerrar sesión
          </button>
        </div>
      </div>

      {aviso !== '' && (
        <div className="mb-4 rounded-2xl border border-vela-verified/40 bg-vela-verified-soft pl-4 pr-1 py-1 text-sm text-vela-text-dim flex items-center justify-between gap-3">
          <span className="py-2">{aviso}</span>
          <button
            onClick={() => setAviso('')}
            aria-label="Cerrar aviso"
            className="w-11 h-11 flex-shrink-0 flex items-center justify-center text-vela-text-faint"
          >
            <IconoCerrar size={20} stroke={2.2} />
          </button>
        </div>
      )}

      {error !== '' && (
        <div className="mb-4 rounded-2xl border border-vela-safety/40 bg-vela-safety-soft p-4 text-sm text-vela-safety">
          {error}
        </div>
      )}

      <BuscadorCuentas onHecho={alGestionar} />

      {cargando ? (
        <p className="text-sm text-vela-text-faint text-center py-12">Cargando...</p>
      ) : solicitudes.length === 0 ? (
        <p className="text-sm text-vela-text-faint text-center py-12">No hay solicitudes pendientes.</p>
      ) : (
        <div className="flex flex-col gap-5">
          <p className="text-xs font-bold text-vela-text-faint tracking-wide">
            {solicitudes.length} PENDIENTE{solicitudes.length === 1 ? '' : 'S'}
          </p>
          {solicitudes.map((s) => (
            <TarjetaSolicitud key={s.perfilId} s={s} onResuelto={alResolver} onGestionado={alGestionar} />
          ))}
        </div>
      )}
    </main>
  );
}

/** Busca cuentas por correo, alias o nombre para poder reiniciarlas o eliminarlas aunque ya no estén pendientes. */
function BuscadorCuentas({ onHecho }: { onHecho: (mensaje: string) => void }) {
  const [consulta, setConsulta] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [resultados, setResultados] = useState<CuentaBuscada[] | null>(null);
  const [errorBusqueda, setErrorBusqueda] = useState('');

  async function buscar() {
    // Se quitan los caracteres que rompen el filtro de la consulta.
    const q = consulta.replace(/[%,()*]/g, ' ').trim();
    if (q.length < 3 || buscando) return;
    setBuscando(true);
    setErrorBusqueda('');
    const supabase = createClient();
    const { data, error } = await supabase
      .from('perfiles')
      .select('id, alias, nombre_completo, correo, estado_verificacion, es_admin')
      .or(`correo.ilike.%${q}%,alias.ilike.%${q}%,nombre_completo.ilike.%${q}%`)
      .order('creado_en', { ascending: false })
      .limit(10);
    setBuscando(false);
    if (error) {
      setErrorBusqueda(`No se pudo buscar: ${error.message}`);
      return;
    }
    setResultados(
      (data ?? []).map((p: any) => ({
        id: p.id,
        alias: p.alias ?? '',
        nombre_completo: p.nombre_completo ?? '',
        correo: p.correo ?? '',
        estado_verificacion: p.estado_verificacion ?? '',
        es_admin: !!p.es_admin,
      })),
    );
  }

  function alHacer(mensaje: string) {
    setResultados(null);
    setConsulta('');
    onHecho(mensaje);
  }

  return (
    <details className="mb-6 rounded-3xl border border-vela-line bg-vela-surface p-5">
      <summary className="cursor-pointer text-sm font-bold text-vela-text">
        Gestionar una cuenta (reiniciar verificación o eliminar)
      </summary>
      <div className="mt-4">
        <div className="flex gap-2">
          <input
            value={consulta}
            onChange={(e) => setConsulta(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && buscar()}
            placeholder="Correo, alias o nombre (mínimo 3 letras)"
            className="flex-1 min-w-0 bg-vela-surface-2 border border-vela-line rounded-2xl px-4 h-12 text-base text-vela-text outline-none focus:border-vela-public/60"
          />
          <button
            onClick={buscar}
            disabled={buscando || consulta.replace(/[%,()*]/g, ' ').trim().length < 3}
            className="h-12 px-5 rounded-full bg-vela-public text-white text-sm font-bold disabled:opacity-50"
          >
            {buscando ? 'Buscando...' : 'Buscar'}
          </button>
        </div>

        {errorBusqueda !== '' && <p className="text-sm text-vela-safety mt-3">{errorBusqueda}</p>}

        {resultados !== null && resultados.length === 0 && (
          <p className="text-sm text-vela-text-faint mt-3">No se encontró ninguna cuenta.</p>
        )}

        {resultados !== null && resultados.length > 0 && (
          <div className="flex flex-col gap-3 mt-4">
            {resultados.map((c) => (
              <div key={c.id} className="rounded-2xl border border-vela-line bg-vela-surface-2 p-4">
                <p className="text-sm font-bold text-vela-text">{c.nombre_completo || c.alias || 'Sin nombre'}</p>
                <p className="text-xs text-vela-text-faint mt-0.5 break-all">
                  {c.correo || 'Sin correo'} · {c.alias || 'sin alias'} · estado: {c.estado_verificacion || '—'}
                </p>
                {c.es_admin ? (
                  <p className="text-xs text-vela-amber mt-2">Cuenta de administrador: no se puede reiniciar ni eliminar.</p>
                ) : (
                  <div className="mt-3">
                    <AccionesCuenta perfilId={c.id} nombre={c.nombre_completo || c.alias || c.correo} onHecho={alHacer} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

type AccionCuenta = 'reiniciar' | 'eliminar';

/** Los dos botones de limpieza, cada uno con su confirmación. */
function AccionesCuenta({ perfilId, nombre, onHecho }: { perfilId: string; nombre: string; onHecho: (mensaje: string) => void }) {
  const [accion, setAccion] = useState<AccionCuenta | null>(null);
  const [texto, setTexto] = useState('');
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState('');

  const puedeConfirmar = accion === 'reiniciar' || (accion === 'eliminar' && texto.trim().toUpperCase() === 'ELIMINAR');

  function cancelar() {
    setAccion(null);
    setTexto('');
    setError('');
  }

  async function confirmar() {
    if (!accion || !puedeConfirmar || procesando) return;
    const accionActual = accion;
    setProcesando(true);
    setError('');
    try {
      const res = await fetch('/api/admin/reiniciar-usuario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ perfilId, accion: accionActual }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setError(json?.error ?? 'No se pudo completar la acción.');
        setProcesando(false);
        return;
      }
      const base =
        accionActual === 'reiniciar'
          ? `Se reinició la verificación de ${nombre}. Al entrar verá "Continuar verificación".`
          : `Se eliminó la cuenta de ${nombre}. Puede registrarse de nuevo desde cero.`;
      const avisos = Array.isArray(json.avisos) && json.avisos.length > 0 ? ` Avisos: ${json.avisos.join(' · ')}` : '';
      setProcesando(false);
      cancelar();
      onHecho(base + avisos);
    } catch {
      setError('No se pudo conectar con el servidor.');
      setProcesando(false);
    }
  }

  if (accion === null) {
    return (
      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          onClick={() => setAccion('reiniciar')}
          className="flex-1 h-12 rounded-full border-2 border-vela-amber text-vela-amber text-sm font-bold flex items-center justify-center"
        >
          Reiniciar verificación
        </button>
        <button
          type="button"
          onClick={() => setAccion('eliminar')}
          className="flex-1 h-12 rounded-full border-2 border-vela-safety text-vela-safety text-sm font-bold flex items-center justify-center"
        >
          Eliminar cuenta
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-vela-line bg-vela-surface p-4">
      {accion === 'reiniciar' ? (
        <>
          <p className="text-sm font-bold text-vela-text mb-1">¿Reiniciar la verificación de {nombre}?</p>
          <p className="text-xs text-vela-text-faint leading-relaxed mb-3">
            Se borran los datos leídos del documento, el resultado de Didit y todas las fotos de verificación. La cuenta,
            el correo y la contraseña se quedan. El estado vuelve a pendiente y la persona repite la verificación al
            entrar. Si tenía la prueba VIP, se quita y se otorga de nuevo al aprobarla.
          </p>
        </>
      ) : (
        <>
          <p className="text-sm font-bold text-vela-safety mb-1">¿Eliminar la cuenta de {nombre}?</p>
          <p className="text-xs text-vela-text-faint leading-relaxed mb-3">
            Se borra TODO: perfil, fotos, documentos, chats, citas, solicitudes, pagos, reseñas y el acceso con su
            correo. No se puede deshacer. Podrá registrarse de nuevo desde cero. Escribe ELIMINAR para confirmar.
          </p>
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="ELIMINAR"
            className="w-full mb-3 bg-vela-surface-2 border border-vela-line rounded-2xl px-4 h-12 text-base text-vela-text outline-none focus:border-vela-safety/60"
          />
        </>
      )}

      {error !== '' && <p className="text-sm text-vela-safety mb-3">{error}</p>}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={cancelar}
          disabled={procesando}
          className="flex-1 h-12 rounded-full bg-vela-surface-2 border border-vela-line text-vela-text-faint text-sm font-bold flex items-center justify-center"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={confirmar}
          disabled={procesando || !puedeConfirmar}
          className={`flex-1 h-12 rounded-full text-white text-sm font-bold flex items-center justify-center disabled:opacity-50 ${
            accion === 'eliminar' ? 'bg-vela-safety' : 'bg-vela-amber'
          }`}
        >
          {procesando ? 'Procesando...' : accion === 'eliminar' ? 'Eliminar para siempre' : 'Sí, reiniciar'}
        </button>
      </div>
    </div>
  );
}

function TarjetaSolicitud({
  s,
  onResuelto,
  onGestionado,
}: {
  s: Solicitud;
  onResuelto: (id: string, msg: string) => void;
  onGestionado: (msg: string) => void;
}) {
  const [rechazando, setRechazando] = useState(false);
  const [comentario, setComentario] = useState('');
  const [procesando, setProcesando] = useState(false);
  const [errorLocal, setErrorLocal] = useState('');

  const comentarioValido = comentario.trim().length >= 10;
  const diditEnCurso = !!s.didit && DIDIT_EN_CURSO.includes(s.didit.estado);
  const hayImagenes = !!(s.selfieUrl || s.documentoUrl || s.reversoUrl || s.retratoUrl);

  function agregarMotivo(m: string) {
    setComentario((prev) => (prev.trim() === '' ? m : prev.includes(m) ? prev : `${prev.trim()} ${m}`));
  }

  async function enviar(decision: 'aprobar' | 'rechazar') {
    if (procesando) return;
    if (decision === 'rechazar' && !comentarioValido) return;
    setProcesando(true);
    setErrorLocal('');
    try {
      const res = await fetch('/api/admin/verificacion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ perfilId: s.perfilId, decision, comentario }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setErrorLocal(json.error ?? 'No se pudo completar la acción.');
        setProcesando(false);
        return;
      }
      if (decision === 'aprobar') {
        onResuelto(s.perfilId, `${s.alias || s.nombre} fue aprobada.`);
      } else if (json.emailEnviado) {
        onResuelto(s.perfilId, `${s.alias || s.nombre} fue rechazada y se envió el correo con tu comentario.`);
      } else {
        onResuelto(
          s.perfilId,
          `${s.alias || s.nombre} fue rechazada, pero el correo NO salió: ${json.emailError ?? 'error desconocido'}.`,
        );
      }
    } catch {
      setErrorLocal('No se pudo conectar con el servidor.');
      setProcesando(false);
    }
  }

  return (
    <div className="bg-vela-surface border border-vela-line rounded-3xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
        <div className="min-w-0">
          <p className="text-xl font-extrabold text-vela-text italic">
            {s.nombre || s.alias}
            {s.edad !== null && <span className="not-italic font-bold text-vela-text-dim">, {s.edad}</span>}
          </p>
          <p className="text-sm text-vela-text-faint mt-0.5">
            {s.rol === 'proveedor' ? 'Quiere ser descubierta' : 'Quiere conocer'} · {s.ciudad || 'Sin ciudad'}
          </p>
        </div>
        <p className="text-xs text-vela-text-faint">
          Registro: {new Date(s.creado).toLocaleDateString('es-SV', { day: 'numeric', month: 'short', year: 'numeric' })}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 text-sm mb-4">
        <p className="py-1 text-vela-text-dim"><span className="text-vela-text-faint">Alias: </span>{s.alias || '—'}</p>
        <p className="py-1 text-vela-text-dim break-all"><span className="text-vela-text-faint">Correo: </span>{s.correo || '—'}</p>
        <p className="py-1 text-vela-text-dim"><span className="text-vela-text-faint">Teléfono: </span>{s.telefono || '—'}</p>
        <p className="py-1 text-vela-text-dim"><span className="text-vela-text-faint">Es: </span>{etiquetaGenero(s.genero)}</p>
        <p className="py-1 text-vela-text-dim"><span className="text-vela-text-faint">Quiere conocer: </span>{etiquetaBusca(s.buscaGeneros)}</p>
      </div>

      {s.datosDoc && (
        <div className="rounded-2xl border border-vela-line bg-vela-surface-2 p-4 text-sm mb-4">
          <p className="font-bold text-vela-text mb-2">Datos leídos del documento</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            <p className="py-1 text-vela-text-dim">
              <span className="text-vela-text-faint">Nombre en el documento: </span>{s.datosDoc.nombre || '—'}
            </p>
            <p className="py-1 text-vela-text-dim">
              <span className="text-vela-text-faint">Nombre registrado: </span>{s.nombre || '—'}
            </p>
            <p className="py-1 text-vela-text-dim">
              <span className="text-vela-text-faint">Nacimiento (documento): </span>{s.datosDoc.nacimiento || '—'}
            </p>
            <p className="py-1 text-vela-text-dim">
              <span className="text-vela-text-faint">Nacimiento (registrado): </span>{s.nacimientoRegistrado || '—'}
            </p>
            <p className="py-1 text-vela-text-dim break-all">
              <span className="text-vela-text-faint">Número: </span>{s.datosDoc.numero || '—'}
            </p>
            <p className="py-1 text-vela-text-dim">
              <span className="text-vela-text-faint">Tipo: </span>{s.datosDoc.tipo || '—'}
              {s.datosDoc.vence ? ` · vence ${s.datosDoc.vence}` : ''}
            </p>
          </div>
        </div>
      )}

      {s.didit && (
        <div className="rounded-2xl border border-vela-line bg-vela-surface-2 p-4 text-sm mb-4">
          <p className="font-bold text-vela-text">
            Verificación automática (Didit): <span className="text-vela-public">{etiquetaDidit(s.didit.estado)}</span>
          </p>
          {s.didit.motivos.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-vela-text-dim leading-relaxed">
              {s.didit.motivos.map((m, i) => <li key={i}>{m}</li>)}
            </ul>
          )}
          <p className="text-[11px] text-vela-text-faint mt-2 break-all">Sesión: {s.didit.sessionId}</p>
          {diditEnCurso && (
            <p className="text-xs text-vela-amber mt-2">La persona todavía no termina la verificación. Espera a que la complete.</p>
          )}
        </div>
      )}

      {s.sinDocumentos ? (
        <div className="rounded-2xl border border-vela-amber/40 bg-vela-surface-2 p-4 text-sm text-vela-text-dim mb-4">
          Esta persona no tiene documentos guardados (se registró antes de que existiera la tabla de verificación, o su
          verificación fue reiniciada). Puedes rechazarla con un comentario para que vuelva a enviarlos.
        </div>
      ) : hayImagenes ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <Imagen titulo="Selfie" url={s.selfieUrl} />
          <Imagen titulo="Documento (frente)" url={s.documentoUrl} />
          {(s.reversoUrl || s.retratoUrl) && <Imagen titulo="Documento (reverso)" url={s.reversoUrl} />}
          {(s.reversoUrl || s.retratoUrl) && <Imagen titulo="Retrato del documento" url={s.retratoUrl} />}
        </div>
      ) : null}

      {errorLocal !== '' && <p className="text-sm text-vela-safety mb-3">{errorLocal}</p>}

      {!rechazando ? (
        <div className="flex gap-3">
          <button
            onClick={() => enviar('aprobar')}
            disabled={procesando || s.sinDocumentos || diditEnCurso}
            className="flex-1 h-14 rounded-full bg-vela-verified text-white text-base font-bold flex items-center justify-center disabled:opacity-50"
          >
            {procesando ? 'Procesando...' : 'Aprobar'}
          </button>
          <button
            onClick={() => setRechazando(true)}
            disabled={procesando}
            className="flex-1 h-14 rounded-full bg-vela-safety text-white text-base font-bold flex items-center justify-center disabled:opacity-50"
          >
            Rechazar
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-vela-line bg-vela-surface-2 p-4">
          <p className="text-sm font-bold text-vela-text mb-1">Comentario para la persona</p>
          <p className="text-xs text-vela-text-faint mb-3">
            Se enviará por correo a {s.correo || 'la persona'}. Explica qué debe corregir.
          </p>
          <div className="flex flex-wrap gap-2 mb-3">
            {MOTIVOS_RAPIDOS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => agregarMotivo(m)}
                className="text-xs bg-vela-surface border border-vela-line text-vela-text-dim rounded-full px-3.5 py-2.5 text-left"
              >
                + {m}
              </button>
            ))}
          </div>
          <textarea
            value={comentario}
            onChange={(e) => setComentario(e.target.value.slice(0, 500))}
            rows={4}
            placeholder="Ej. La foto del documento sale borrosa, súbela de nuevo con buena luz."
            className="w-full bg-vela-surface border border-vela-line rounded-2xl px-4 py-3 text-base text-vela-text outline-none focus:border-vela-public/60 resize-none"
          />
          <div className="flex items-center justify-between mt-1.5 mb-4">
            <span className="text-xs text-vela-text-faint">
              {comentarioValido ? ' ' : 'Mínimo 10 caracteres'}
            </span>
            <span className="text-xs text-vela-text-faint">{comentario.length}/500</span>
          </div>
          <div className="flex gap-3">
            <button
              onClick={() => { setRechazando(false); setComentario(''); setErrorLocal(''); }}
              disabled={procesando}
              className="flex-1 h-14 rounded-full bg-vela-surface border border-vela-line text-vela-text-faint text-base font-bold flex items-center justify-center"
            >
              Cancelar
            </button>
            <button
              onClick={() => enviar('rechazar')}
              disabled={procesando || !comentarioValido}
              className="flex-1 h-14 rounded-full bg-vela-safety text-white text-base font-bold flex items-center justify-center text-center leading-tight disabled:opacity-50"
            >
              {procesando ? 'Enviando...' : 'Rechazar y enviar correo'}
            </button>
          </div>
        </div>
      )}

      <div className="mt-4 pt-4 border-t border-vela-line">
        <p className="text-[11px] font-bold text-vela-text-faint tracking-wide mb-2">LIMPIEZA DE LA CUENTA</p>
        <AccionesCuenta perfilId={s.perfilId} nombre={s.alias || s.nombre || s.correo} onHecho={onGestionado} />
      </div>
    </div>
  );
}

function Imagen({ titulo, url }: { titulo: string; url: string | null }) {
  return (
    <div>
      <p className="text-xs text-vela-text-faint mb-1.5">{titulo}</p>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={titulo} className="w-full max-h-72 object-contain rounded-2xl border border-vela-line bg-black/20" />
        </a>
      ) : (
        <div className="w-full h-40 rounded-2xl border border-dashed border-vela-line flex items-center justify-center text-sm text-vela-text-faint">
          No disponible
        </div>
      )}
    </div>
  );
}