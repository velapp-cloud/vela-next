'use client';

/**
 * components/AccionesCuentaAdmin.tsx
 * Los dos botones de limpieza de una cuenta, cada uno con su confirmación:
 *  - Reiniciar verificación: borra datos y fotos de la verificación; la persona la repite con su misma cuenta.
 *  - Eliminar cuenta: borra la cuenta completa; la persona puede registrarse de nuevo desde cero.
 * Llama a POST /api/admin/reiniciar-usuario (que revisa que quien llama sea admin).
 */
import { useState } from 'react';

type Accion = 'reiniciar' | 'eliminar';

export default function AccionesCuentaAdmin({
  perfilId,
  nombre,
  onHecho,
}: {
  perfilId: string;
  nombre: string;
  onHecho: (mensaje: string) => void;
}) {
  const [accion, setAccion] = useState<Accion | null>(null);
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
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setAccion('reiniciar')}
          className="w-full h-11 rounded-full border-2 border-vela-amber text-vela-amber text-xs font-bold flex items-center justify-center"
        >
          Reiniciar verificación
        </button>
        <button
          type="button"
          onClick={() => setAccion('eliminar')}
          className="w-full h-11 rounded-full border-2 border-vela-safety text-vela-safety text-xs font-bold flex items-center justify-center"
        >
          Eliminar cuenta
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-vela-line bg-vela-surface-2 p-3">
      {accion === 'reiniciar' ? (
        <>
          <p className="text-sm font-bold text-vela-text mb-1">¿Reiniciar la verificación de {nombre}?</p>
          <p className="text-xs text-vela-text-faint leading-relaxed mb-3">
            Se borran los datos leídos del documento, el resultado de Didit y las fotos de verificación. La cuenta, el
            correo y la contraseña se quedan. Vuelve a pendiente y la persona repite la verificación al entrar. Si tenía
            la prueba VIP, se quita y se otorga de nuevo al aprobarla.
          </p>
        </>
      ) : (
        <>
          <p className="text-sm font-bold text-vela-safety mb-1">¿Eliminar la cuenta de {nombre}?</p>
          <p className="text-xs text-vela-text-faint leading-relaxed mb-3">
            Se borra TODO: perfil, fotos, documentos, chats, citas, solicitudes, pagos, reseñas y el acceso con su correo.
            No se puede deshacer. Escribe ELIMINAR para confirmar.
          </p>
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="ELIMINAR"
            className="w-full mb-3 bg-vela-surface border border-vela-line rounded-xl px-3 h-11 text-sm text-vela-text outline-none focus:border-vela-safety/60"
          />
        </>
      )}

      {error !== '' && <p className="text-xs text-vela-safety mb-3">{error}</p>}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={cancelar}
          disabled={procesando}
          className="flex-1 h-11 rounded-full bg-vela-surface border border-vela-line text-vela-text-faint text-xs font-bold flex items-center justify-center"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={confirmar}
          disabled={procesando || !puedeConfirmar}
          className={`flex-1 h-11 rounded-full text-white text-xs font-bold flex items-center justify-center disabled:opacity-50 ${
            accion === 'eliminar' ? 'bg-vela-safety' : 'bg-vela-amber'
          }`}
        >
          {procesando ? 'Procesando...' : accion === 'eliminar' ? 'Eliminar' : 'Sí, reiniciar'}
        </button>
      </div>
    </div>
  );
}