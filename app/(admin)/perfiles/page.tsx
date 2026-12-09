'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { TarjetaPerfilAdmin, type PerfilAdmin } from '@/components/AdminPerfil';
import { IconoCerrar } from '@/components/iconos';

const PAGINA = 48;

export default function PerfilesAprobados() {
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [perfiles, setPerfiles] = useState<PerfilAdmin[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [limite, setLimite] = useState(PAGINA);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    const supabase = createClient();

    const { data, error: errPerfiles } = await supabase
      .from('perfiles')
      .select('id, alias, nombre_completo, correo, telefono, rol, es_admin, plan, cuenta_eliminada, creado_en')
      .or('estado_verificacion.eq.aprobado,es_admin.eq.true')
      .order('creado_en', { ascending: false });

    if (errPerfiles) {
      setError(`No se pudieron cargar los perfiles: ${errPerfiles.message}`);
      setCargando(false);
      return;
    }

    // Fecha en que se aprobó el registro: última revisión sin motivo de rechazo.
    const { data: verifs } = await supabase
      .from('verificaciones_identidad')
      .select('perfil_id, revisado_en')
      .not('revisado_en', 'is', null)
      .is('motivo_rechazo', null)
      .order('revisado_en', { ascending: false });

    const aprobadoPor: Record<string, string> = {};
    (verifs ?? []).forEach((v: any) => {
      if (!aprobadoPor[v.perfil_id]) aprobadoPor[v.perfil_id] = v.revisado_en;
    });

    const lista: PerfilAdmin[] = (data ?? [])
      .filter((p: any) => p.cuenta_eliminada !== true)
      .map((p: any) => ({
        id: p.id,
        alias: p.alias ?? '',
        nombre: p.nombre_completo ?? '',
        correo: p.correo ?? '',
        telefono: p.telefono ?? '',
        rol: p.rol ?? '',
        esAdmin: p.es_admin === true,
        plan: p.plan ?? 'basico',
        fecha: aprobadoPor[p.id] ?? null,
        fechaEtiqueta: 'Aprobado',
      }));

    setPerfiles(lista);
    setCargando(false);
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  /** Después de reiniciar o eliminar una cuenta: se muestra el aviso y se recarga la lista. */
  function alGestionar(mensaje: string) {
    setAviso(mensaje);
    cargar();
  }

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return perfiles;
    return perfiles.filter(
      (p) =>
        p.alias.toLowerCase().includes(q) ||
        p.nombre.toLowerCase().includes(q) ||
        p.correo.toLowerCase().includes(q),
    );
  }, [perfiles, busqueda]);

  return (
    <main className="flex-1 px-5 py-6 max-w-5xl mx-auto w-full">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 className="text-xl font-extrabold text-vela-text">Perfiles aprobados</h1>
          <p className="text-xs text-vela-text-faint mt-0.5">Cuentas verificadas y activas en Vela.</p>
        </div>
        <div className="bg-vela-surface border border-vela-line border-l-2 border-l-vela-public rounded-xl px-5 py-3">
          <p className="text-[10px] font-bold tracking-wide text-vela-text-faint">CUENTAS ACTIVAS</p>
          <p className="text-3xl font-extrabold text-vela-text leading-tight">{perfiles.length}</p>
        </div>
      </div>

      <input
        value={busqueda}
        onChange={(e) => { setBusqueda(e.target.value); setLimite(PAGINA); }}
        placeholder="Buscar por alias, nombre o correo..."
        className="w-full mb-4 bg-vela-surface-2 border border-vela-line rounded-xl px-4 py-3 text-sm text-vela-text outline-none focus:border-vela-public/60"
      />

      {aviso !== '' && (
        <div className="mb-4 rounded-xl border border-vela-verified/40 bg-vela-verified-soft pl-4 pr-1 py-1 text-xs text-vela-text-dim flex items-center justify-between gap-3">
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
        <div className="mb-4 rounded-xl border border-vela-safety/40 bg-vela-safety-soft p-3 text-xs text-vela-safety">{error}</div>
      )}

      {cargando ? (
        <p className="text-sm text-vela-text-faint text-center py-12">Cargando...</p>
      ) : filtrados.length === 0 ? (
        <p className="text-sm text-vela-text-faint text-center py-12">
          {busqueda ? 'Ningún perfil coincide con tu búsqueda.' : 'Aún no hay perfiles aprobados.'}
        </p>
      ) : (
        <>
          <p className="text-[11px] text-vela-text-faint mb-3">
            Mostrando {Math.min(limite, filtrados.length)} de {filtrados.length}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filtrados.slice(0, limite).map((p) => (
              <TarjetaPerfilAdmin key={p.id} p={p} onGestionado={alGestionar} />
            ))}
          </div>
          {filtrados.length > limite && (
            <button
              onClick={() => setLimite((l) => l + PAGINA)}
              className="mt-5 w-full py-3 rounded-full bg-vela-surface-2 border border-vela-line text-sm font-semibold text-vela-text-dim"
            >
              Ver más
            </button>
          )}
        </>
      )}
    </main>
  );
}