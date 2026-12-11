'use client';

/**
 * lib/session/SessionProvider.tsx
 * Equivalente seguro a SESSION + hidratarSession (Expo). Vive
 * SOLAMENTE en el navegador (por eso 'use client' arriba) — cada
 * pestaña de cada persona tiene su propia instancia de este Context,
 * nunca se comparte entre usuarios ni entre peticiones del servidor.
 *
 * Recordar el bug real que corregimos en la version de Expo: alli el
 * problema era una CARRERA DE TIEMPOS (se liberaba la pantalla antes
 * de que SESSION terminara de llenarse). Aqui ese riesgo desaparece
 * por diseño: "cargando" empieza en true y solo pasa a false DESPUES
 * de que "perfil" ya tiene los datos reales — o los guardados de la visita anterior
 * de ESTA misma persona (se actualizan enseguida en segundo plano).
 *
 * Velocidad:
 *  - La sesión se lee del dispositivo (getSession), sin viaje a la red. La seguridad real la hace la base (RLS).
 *  - Perfil y hobbies se piden a la vez, y solo las columnas que se usan.
 *  - Se guarda una copia del perfil en el dispositivo: la próxima vez la pantalla aparece al instante.
 *    Se borra al cerrar sesión.
 *  - Ya no se vuelve a cargar el perfil por la renovación automática del token ni por el evento inicial.
 *
 * Plan efectivo: si el plan pagado (o la prueba VIP) ya venció según plan_vence_en, la sesión
 * lo trata como "básico" aunque la base todavía no lo haya bajado (el cron lo baja cada 15 min).
 * Prueba VIP: enPrueba es true mientras plan_prueba_fin no haya pasado y no se haya pagado un plan
 * que extienda el vencimiento más allá de la prueba. El popup de aviso se muestra una sola vez.
 */
import { createContext, useContext, useEffect, useState, useCallback, useRef, ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Plan } from '@/lib/planes/capacidades';
import PopupPruebaVip from '@/components/PopupPruebaVip';

export type Rol = 'cliente' | 'proveedor';

export type PerfilSesion = {
  id: string;
  alias: string;
  rol: Rol;
  plan: Plan;
  avatarColor: string;
  fotos: string[];
  calificacionProm: number;
  perfilActivo: boolean;
  verificado: boolean;
  regalo: string;
  estatura: string;
  ciudad: string;
  hobbies: string[];
  esAdmin: boolean;
  /** Fecha (ISO) en que termina el plan actual, o null si no vence. */
  planVenceEn: string | null;
  /** Fecha (ISO) en que termina la prueba VIP gratis, o null si nunca tuvo prueba. */
  planPruebaFin: string | null;
  /** true mientras la persona está usando la prueba VIP gratis. */
  enPrueba: boolean;
};

type SessionContextType = {
  perfil: PerfilSesion | null;
  cargando: boolean;
  refrescar: () => Promise<void>;
  cerrarSesion: () => Promise<void>;
};

const SessionContext = createContext<SessionContextType | null>(null);

const CLAVE_CACHE = 'vela:perfil-sesion';

// Solo las columnas que usa la sesión (antes se traía todo el perfil, incluidos teléfono y correo).
const COLUMNAS_PERFIL =
  'id, alias, rol, plan, avatar_color, fotos, calificacion_prom, perfil_activo, estado_verificacion, regalo, estatura, ciudad, es_admin, plan_vence_en, plan_prueba_fin';

/** Copia del perfil guardada en este dispositivo, solo si es de la misma persona que tiene la sesión abierta. */
function leerCache(userId: string): PerfilSesion | null {
  try {
    const crudo = localStorage.getItem(CLAVE_CACHE);
    if (!crudo) return null;
    const p = JSON.parse(crudo) as PerfilSesion;
    if (!p || p.id !== userId) return null;

    // El tiempo pasó desde que se guardó: se vuelve a calcular si el plan ya venció o la prueba terminó.
    const ahora = Date.now();
    const vence = p.planVenceEn ? new Date(p.planVenceEn).getTime() : null;
    const plan: Plan = p.plan !== 'basico' && vence !== null && vence < ahora && !p.esAdmin ? 'basico' : p.plan;
    const fin = p.planPruebaFin ? new Date(p.planPruebaFin).getTime() : null;
    const enPrueba = fin !== null && fin > ahora && plan !== 'basico' && (vence === null || vence <= fin + 60_000);
    return { ...p, plan, enPrueba };
  } catch {
    return null;
  }
}

function guardarCache(p: PerfilSesion | null) {
  try {
    if (p) localStorage.setItem(CLAVE_CACHE, JSON.stringify(p));
    else localStorage.removeItem(CLAVE_CACHE);
  } catch {
    // sin almacenamiento: todo funciona igual, solo sin la copia rápida
  }
}

/**
 * Devuelve el perfil real, null si no hay sesión, o undefined si no se pudo consultar
 * (por ejemplo, sin internet): en ese caso se conserva lo que ya se estaba mostrando.
 */
async function cargarPerfilReal(): Promise<PerfilSesion | null | undefined> {
  const supabase = createClient();
  // getSession lee la sesión guardada en el dispositivo (sin ir a la red).
  const { data: sesion } = await supabase.auth.getSession();
  const userId = sesion.session?.user?.id;
  if (!userId) return null;

  const [resPerfil, resHobbies] = await Promise.all([
    supabase.from('perfiles').select(COLUMNAS_PERFIL).eq('id', userId).single(),
    supabase.from('perfil_hobbies').select('hobbies(label)').eq('perfil_id', userId),
  ]);

  const p: any = resPerfil.data;
  if (resPerfil.error || !p) {
    console.error('Error cargando perfil de sesión:', resPerfil.error);
    return undefined;
  }

  const hobbies = (resHobbies.data ?? [])
    .map((h: any) => h.hobbies?.label)
    .filter((l: any): l is string => !!l);

  // Plan efectivo: un plan vencido cuenta como básico sin esperar al cron.
  const ahora = Date.now();
  const planBase: Plan = p.plan ?? 'basico';
  const vence: number | null = p.plan_vence_en ? new Date(p.plan_vence_en).getTime() : null;
  const venció = planBase !== 'basico' && vence !== null && vence < ahora && !p.es_admin;
  const planEfectivo: Plan = venció ? 'basico' : planBase;

  // En prueba: la prueba no ha terminado y el plan no se extendió más allá del fin de la prueba.
  const pruebaFin: number | null = p.plan_prueba_fin ? new Date(p.plan_prueba_fin).getTime() : null;
  const enPrueba =
    pruebaFin !== null &&
    pruebaFin > ahora &&
    planEfectivo !== 'basico' &&
    (vence === null || vence <= pruebaFin + 60_000);

  return {
    id: p.id,
    alias: p.alias,
    rol: p.rol,
    plan: planEfectivo,
    avatarColor: p.avatar_color,
    fotos: p.fotos ?? [],
    calificacionProm: p.calificacion_prom ?? 5,
    perfilActivo: p.perfil_activo ?? true,
    verificado: p.estado_verificacion === 'aprobado',
    regalo: p.regalo ?? '',
    estatura: p.estatura ?? '',
    ciudad: p.ciudad ?? '',
    hobbies,
    esAdmin: !!p.es_admin,
    planVenceEn: p.plan_vence_en ?? null,
    planPruebaFin: p.plan_prueba_fin ?? null,
    enPrueba,
  };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [perfil, setPerfil] = useState<PerfilSesion | null>(null);
  const [cargando, setCargando] = useState(true);
  // Id de la persona cuyo perfil se está mostrando (para no recargar si el evento es de la misma persona).
  const perfilIdRef = useRef<string | null>(null);

  const aplicar = useCallback((p: PerfilSesion | null) => {
    perfilIdRef.current = p?.id ?? null;
    setPerfil(p);
    guardarCache(p);
  }, []);

  const cargarYGuardar = useCallback(
    async (mostrarCarga: boolean) => {
      if (mostrarCarga) setCargando(true);
      const nuevo = await cargarPerfilReal();
      if (nuevo !== undefined) aplicar(nuevo);
      setCargando(false);
    },
    [aplicar],
  );

  // Versión pública: igual que antes, marca "cargando" mientras vuelve a pedir el perfil.
  const refrescar = useCallback(() => cargarYGuardar(true), [cargarYGuardar]);

  useEffect(() => {
    const supabase = createClient();
    let vivo = true;

    (async () => {
      // 1) Si ya conocemos a esta persona de otra visita, se muestra su perfil al instante.
      const { data: sesion } = await supabase.auth.getSession();
      if (!vivo) return;
      const userId = sesion.session?.user?.id;
      let hayCopia = false;
      if (userId) {
        const guardado = leerCache(userId);
        if (guardado) {
          perfilIdRef.current = guardado.id;
          setPerfil(guardado);
          setCargando(false);
          hayCopia = true;
        }
      } else {
        guardarCache(null);
      }
      // 2) Siempre se pide el perfil real; si había copia, se hace en segundo plano.
      await cargarYGuardar(!hayCopia);
    })();

    // Si la sesion cambia (login, logout) en cualquier parte de la app, este Context se entera.
    // El evento inicial y la renovación automática del token no cambian el perfil: se ignoran.
    const { data: listener } = supabase.auth.onAuthStateChange((evento, sesion) => {
      if (evento === 'INITIAL_SESSION' || evento === 'TOKEN_REFRESHED') return;
      if (evento === 'SIGNED_OUT') {
        aplicar(null);
        setCargando(false);
        return;
      }
      const idSesion = sesion?.user?.id ?? null;
      // Volver a la pestaña puede avisar "SIGNED_IN" de la misma persona: no hay nada que recargar.
      if (evento === 'SIGNED_IN' && idSesion && idSesion === perfilIdRef.current) return;
      // Se difiere para no llamar a Supabase dentro del propio aviso de cambio de sesión.
      setTimeout(() => { cargarYGuardar(false); }, 0);
    });

    return () => {
      vivo = false;
      listener.subscription.unsubscribe();
    };
  }, [cargarYGuardar, aplicar]);

  const cerrarSesion = useCallback(async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    aplicar(null);
  }, [aplicar]);

  return (
    <SessionContext.Provider value={{ perfil, cargando, refrescar, cerrarSesion }}>
      {children}
      {perfil && perfil.enPrueba && perfil.planPruebaFin && (
        <PopupPruebaVip perfilId={perfil.id} finISO={perfil.planPruebaFin} />
      )}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextType {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession debe usarse dentro de <SessionProvider>');
  return ctx;
}