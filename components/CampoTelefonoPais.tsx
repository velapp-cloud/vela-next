'use client';

/**
 * components/CampoTelefonoPais.tsx
 * Campo de teléfono con selector de país (los mismos países del registro).
 * El Salvador viene por defecto (pasa PAISES[0] como valor inicial de "pais").
 * Al escribir solo se aceptan dígitos y se respeta el largo máximo del país elegido.
 * Muestra cuántos dígitos pide el país y un aviso si el largo no es correcto.
 *
 * Uso:
 *   const [pais, setPais] = useState<Pais>(PAISES[0]);
 *   const [telefono, setTelefono] = useState('');
 *   <CampoTelefonoPais pais={pais} onPais={setPais} telefono={telefono} onTelefono={setTelefono} />
 *   // válido si: telefonoPaisValido(pais.codigo, telefono)
 *   // guardar:   pais_code: pais.codigo, pais_dial: pais.dial, telefono
 */
import { useState } from 'react';
import { PAISES, type Pais } from '@/lib/paises/paises';
import {
  limpiarTelefono,
  telefonoPaisValido,
  textoLargoTelefono,
} from '@/lib/paises/largosTelefono';

type Props = {
  pais: Pais;
  onPais: (p: Pais) => void;
  telefono: string;
  onTelefono: (digitos: string) => void;
  etiqueta?: string;
  requerido?: boolean;
};

export default function CampoTelefonoPais({
  pais,
  onPais,
  telefono,
  onTelefono,
  etiqueta = 'Teléfono',
  requerido = true,
}: Props) {
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState('');

  const texto = busqueda.trim().toLowerCase();
  const filtrados = PAISES.filter(
    (p) => p.nombre.toLowerCase().includes(texto) || p.dial.includes(texto),
  );

  const incorrecto = telefono.length > 0 && !telefonoPaisValido(pais.codigo, telefono);

  function elegir(p: Pais) {
    onPais(p);
    // Si el nuevo país admite menos dígitos, se recorta el número ya escrito.
    onTelefono(limpiarTelefono(p.codigo, telefono));
    setAbierto(false);
    setBusqueda('');
  }

  return (
    <div>
      <label className="text-xs font-medium text-vela-text-faint">
        {etiqueta}
        {requerido && (
          <span className="text-[#D91F3A] font-bold ml-0.5" aria-hidden="true">*</span>
        )}
      </label>

      <div className="flex gap-2 mt-1.5">
        <button
          type="button"
          onClick={() => { setAbierto((v) => !v); setBusqueda(''); }}
          aria-expanded={abierto}
          aria-label={`País: ${pais.nombre}. Cambiar país`}
          className="bg-vela-surface-2 border border-vela-line rounded-2xl px-3.5 h-14 text-base font-bold text-vela-text whitespace-nowrap"
        >
          {pais.codigo} {pais.dial} ▾
        </button>
        <input
          value={telefono}
          onChange={(e) => onTelefono(limpiarTelefono(pais.codigo, e.target.value))}
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder="Número"
          className="flex-1 min-w-0 bg-vela-surface-2 border border-vela-line rounded-2xl px-4 h-14 text-base text-vela-text outline-none focus:border-vela-public/60"
        />
      </div>

      {abierto && (
        <div className="mt-2 bg-vela-surface border border-vela-line rounded-2xl max-h-56 overflow-hidden flex flex-col">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar país..."
            autoFocus
            className="px-3 py-2.5 text-sm bg-vela-surface-2 border-b border-vela-line outline-none text-vela-text"
          />
          <div className="overflow-y-auto">
            {filtrados.map((p) => (
              <button
                key={p.codigo}
                type="button"
                onClick={() => elegir(p)}
                className={`w-full text-left px-3 py-2.5 text-sm text-vela-text hover:bg-vela-surface-2 flex justify-between border-b border-vela-line last:border-b-0 ${
                  p.codigo === pais.codigo ? 'bg-vela-public-soft' : ''
                }`}
              >
                <span>{p.nombre}</span>
                <span className="text-vela-text-faint">{p.dial}</span>
              </button>
            ))}
            {filtrados.length === 0 && (
              <p className="px-3 py-3 text-sm text-vela-text-faint">No se encontró ese país.</p>
            )}
          </div>
        </div>
      )}

      {incorrecto ? (
        <p className="text-xs text-vela-safety mt-1.5">
          El teléfono de {pais.nombre} debe tener {textoLargoTelefono(pais.codigo)}.
        </p>
      ) : (
        <p className="text-[11px] text-vela-text-faint mt-1.5">
          {pais.nombre}: {textoLargoTelefono(pais.codigo)}, sin el prefijo {pais.dial}.
        </p>
      )}
    </div>
  );
}