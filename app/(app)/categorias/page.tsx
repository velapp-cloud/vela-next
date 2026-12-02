'use client';

/**
 * app/(app)/categorias/page.tsx
 * Módulo "Explorar" (solo clientes, plan VIP): categorías por tipo de compañía y lugar del encuentro.
 * Los "Límites y condiciones" de las proveedoras NO se pueden explorar (el servidor también lo impide).
 * Dentro de un grupo las opciones se combinan con "o"; entre grupos, con "y".
 * Perfiles que ve: los mismos permitidos en Swipe (bloqueos, activos, género en ambos sentidos).
 */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { useSession } from '@/lib/session/SessionProvider';
import { useAccesoPlan } from '@/lib/planes/accesoPlan';
import { CATEGORIAS_CHIPS } from '@/lib/chips/chipsPreferencia';

type Grupo = 'compania' | 'lugar';

// Orden en pantalla. Los límites no están aquí a propósito.
const GRUPOS: Grupo[] = ['compania', 'lugar'];

// Chips que quieras esconder de la pantalla (por ejemplo ['Motel']). Vacío = se muestran todos.
const CHIPS_OCULTOS: string[] = [];

const EMOJI: Record<string, string> = {
  'Cena romántica': '🍷',
  'Cita de novios': '💕',
  'Solo conversación': '💬',
  'Acompañamiento a evento': '🎟️',
  'Compañía para viaje': '✈️',
  'Paseo o actividad al aire libre': '🌿',
  'Acompañamiento a compromiso familiar': '👨‍👩‍👧',
  'Salida a bailar': '💃',
  'Tarde de café y charla': '☕',
  'Celebración especial': '🥂',
  'Hotel': '🏨',
  'Motel': '🛏️',
  'Restaurante': '🍽️',
  'Café': '☕',
  'Centro comercial': '🛍️',
  'Parque o al aire libre': '🌳',
  'Apartamento privado': '🏢',
  'Residencia privada': '🏡',
  'Evento social': '🎉',
  'Bar o discoteca': '🍸',
  'Cine': '🎬',
  'Playa': '🏖️',
};

type PerfilTarjeta = {
  id: string;
  alias: string;
  ciudad: string;
  foto: string | null;
  color: string;
};

export default function Categorias() {
  const { perfil, cargando } = useSession();
  const { tieneAcceso, requerir } = useAccesoPlan();

  const [sel, setSel] = useState<Record<Grupo, string[]>>({ compania: [], lugar: [] });
  const [conteo, setConteo] = useState<Record<string, number> | null>(null);
  const [resultados, setResultados] = useState<PerfilTarjeta[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState('');

  const esCliente = perfil?.rol === 'cliente';
  const esVip = esCliente && tieneAcceso('explorar_categorias');
  const hayFiltro = sel.compania.length + sel.lugar.length > 0;

  const categorias = useMemo(
    () =>
      GRUPOS.map((id) => CATEGORIAS_CHIPS.find((c) => c.id === id)).filter(
        (c): c is NonNullable<typeof c> => !!c,
      ),
    [],
  );

  // Cuántos perfiles hay por chip.
  useEffect(() => {
    if (!esVip) return;
    let vivo = true;
    (async () => {
      const supabase = createClient();
      const { data, error: err } = await supabase.rpc('explorar_categorias_conteo');
      if (!vivo) return;
      if (err) {
        setError('No se pudieron cargar las categorías. Intenta de nuevo.');
        setConteo({});
        return;
      }
      const mapa: Record<string, number> = {};
      (data ?? []).forEach((r: { chip: string; total: number }) => { mapa[r.chip] = r.total; });
      setConteo(mapa);
    })();
    return () => { vivo = false; };
  }, [esVip]);

  // Perfiles que coinciden con lo seleccionado.
  useEffect(() => {
    if (!esVip) return;
    if (!hayFiltro) {
      setResultados([]);
      return;
    }
    let vivo = true;
    setBuscando(true);
    setError('');
    (async () => {
      const supabase = createClient();
      const { data: ids, error: errIds } = await supabase.rpc('explorar_por_chips', {
        p_lugar: sel.lugar,
        p_compania: sel.compania,
      });
      if (!vivo) return;
      if (errIds) {
        setError('No se pudieron cargar los perfiles. Intenta de nuevo.');
        setResultados([]);
        setBuscando(false);
        return;
      }
      const lista = (ids ?? []).map((r: { perfil_id: string }) => r.perfil_id);
      if (lista.length === 0) {
        setResultados([]);
        setBuscando(false);
        return;
      }
      const { data: perfiles, error: errPerfiles } = await supabase
        .from('perfiles_publicos')
        .select('*')
        .in('id', lista);
      if (!vivo) return;
      if (errPerfiles) {
        setError('No se pudieron cargar los perfiles. Intenta de nuevo.');
        setResultados([]);
        setBuscando(false);
        return;
      }
      setResultados(
        (perfiles ?? []).map((p: any) => ({
          id: p.id,
          alias: p.alias ?? '',
          ciudad: p.ciudad ?? '',
          foto: Array.isArray(p.fotos) && p.fotos.length > 0 ? p.fotos[0] : null,
          color: p.avatar_color ?? '#D91F3A',
        })),
      );
      setBuscando(false);
    })();
    return () => { vivo = false; };
  }, [esVip, hayFiltro, sel]);

  function alternar(grupo: Grupo, chip: string) {
    setSel((prev) => {
      const actual = prev[grupo];
      return {
        ...prev,
        [grupo]: actual.includes(chip) ? actual.filter((c) => c !== chip) : [...actual, chip],
      };
    });
  }

  if (cargando) {
    return <p className="text-sm text-vela-text-faint text-center py-12">Cargando...</p>;
  }

  if (!esCliente) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center text-center px-6 gap-3">
        <p className="text-4xl" aria-hidden="true">🧭</p>
        <h1 className="text-xl font-bold text-vela-text">Explorar es para quienes quieren conocer</h1>
        <p className="text-sm text-vela-text-faint max-w-xs">
          Tu perfil recibe solicitudes. Revísalas desde la pantalla de Swipe.
        </p>
        <Link href="/explorar" className="mt-2 h-12 px-6 rounded-full bg-vela-public text-white text-sm font-bold flex items-center">
          Ir a Swipe
        </Link>
      </main>
    );
  }

  // ─── Bloqueado: no es VIP ───
  if (!esVip) {
    return (
      <main className="flex-1 px-4 py-5 pb-24 max-w-2xl mx-auto w-full">
        <h1 className="text-2xl font-extrabold text-vela-text">Explorar</h1>
        <p className="text-sm text-vela-text-faint mt-1">Descubre por el tipo de plan que tienes en mente.</p>

        <div className="relative mt-5">
          <div className="grid grid-cols-2 gap-3 blur-[3px] opacity-60 select-none pointer-events-none" aria-hidden="true">
            {['Cena romántica', 'Salida a bailar', 'Tarde de café y charla', 'Celebración especial', 'Solo conversación', 'Paseo o actividad al aire libre'].map((c) => (
              <div key={c} className="rounded-2xl border border-vela-line bg-vela-surface p-4 h-24 flex flex-col justify-between">
                <span className="text-2xl">{EMOJI[c]}</span>
                <span className="text-sm font-bold text-vela-text">{c}</span>
              </div>
            ))}
          </div>

          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
            <p className="text-4xl mb-2" aria-hidden="true">🔒</p>
            <h2 className="text-lg font-extrabold text-vela-text">Exclusivo del plan VIP</h2>
            <p className="text-sm text-vela-text-dim mt-1 max-w-xs">
              Explora perfiles por compañía y lugar de encuentro, sin límite de zona.
            </p>
            <button
              type="button"
              onClick={() => requerir('explorar_categorias')}
              className="mt-4 h-12 px-8 rounded-full bg-vela-public text-white text-sm font-bold"
            >
              Desbloquear con VIP
            </button>
          </div>
        </div>
      </main>
    );
  }

  // ─── VIP ───
  return (
    <main className="flex-1 px-4 py-5 pb-24 max-w-2xl mx-auto w-full">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-vela-text">Explorar</h1>
          <p className="text-sm text-vela-text-faint mt-1">Elige lo que buscas y mira quién coincide.</p>
        </div>
        {hayFiltro && (
          <button
            type="button"
            onClick={() => setSel({ compania: [], lugar: [] })}
            className="h-10 px-4 rounded-full bg-vela-surface-2 border border-vela-line text-xs font-bold text-vela-text shrink-0"
          >
            Limpiar
          </button>
        )}
      </div>

      {error !== '' && <p className="mt-3 text-sm text-vela-safety">{error}</p>}

      {conteo === null ? (
        <p className="text-sm text-vela-text-faint text-center py-12">Cargando categorías...</p>
      ) : (
        categorias.map((cat) => {
          const chips = cat.chips.filter((c) => !CHIPS_OCULTOS.includes(c) && (conteo[c] ?? 0) > 0);
          if (chips.length === 0) return null;
          return (
            <section key={cat.id} className="mt-6">
              <h2 className="text-sm font-bold text-vela-text-dim mb-2.5">{cat.label}</h2>
              <div className="grid grid-cols-2 gap-3">
                {chips.map((chip) => {
                  const activo = sel[cat.id as Grupo].includes(chip);
                  const n = conteo[chip] ?? 0;
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => alternar(cat.id as Grupo, chip)}
                      aria-pressed={activo}
                      className={`text-left rounded-2xl border-2 p-4 min-h-24 flex flex-col justify-between transition ${
                        activo ? 'border-vela-public bg-vela-public-soft' : 'border-vela-line bg-vela-surface'
                      }`}
                    >
                      <span className="text-2xl" aria-hidden="true">{EMOJI[chip] ?? '✨'}</span>
                      <span>
                        <span className="block text-sm font-bold text-vela-text leading-snug">{chip}</span>
                        <span className="block text-[11px] text-vela-text-faint mt-0.5">
                          {n} {n === 1 ? 'perfil' : 'perfiles'}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })
      )}

      {conteo !== null && Object.keys(conteo).length === 0 && error === '' && (
        <p className="text-sm text-vela-text-faint text-center py-10">
          Aún no hay perfiles en estas categorías. Vuelve pronto.
        </p>
      )}

      {hayFiltro && (
        <section className="mt-8">
          <h2 className="text-sm font-bold text-vela-text-dim mb-2.5">
            {buscando ? 'Buscando...' : `${resultados.length} ${resultados.length === 1 ? 'perfil' : 'perfiles'}`}
          </h2>

          {!buscando && resultados.length === 0 ? (
            <p className="text-sm text-vela-text-faint text-center py-8">
              Nadie coincide con esa combinación. Prueba quitando alguna opción.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {resultados.map((p) => (
                <Link
                  key={p.id}
                  href={`/perfil-detalle/${p.id}`}
                  className="relative block aspect-[4/5] rounded-2xl overflow-hidden border border-vela-line"
                  style={{ backgroundColor: p.color }}
                >
                  {p.foto && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.foto} alt={p.alias} className="absolute inset-0 w-full h-full object-cover" />
                  )}
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-3">
                    <span className="block text-sm font-bold text-white">{p.alias}</span>
                    {p.ciudad && <span className="block text-[11px] text-white/80">{p.ciudad}</span>}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}