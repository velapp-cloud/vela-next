/**
 * lib/paises/largosTelefono.ts
 * Largo del número de teléfono (sin el prefijo del país) para cada país de lib/paises/paises.ts.
 * Se usa en los contactos de emergencia para que el número respete el país elegido.
 *
 * Los largos son del número MÓVIL, sin el 0 inicial que algunos países usan para llamadas locales.
 * Donde varía, se indica un rango [mínimo, máximo].
 */
import { PAISES, type Pais } from '@/lib/paises/paises';

const LARGOS: Record<string, [number, number]> = {
  SV: [8, 8],
  GT: [8, 8],
  HN: [8, 8],
  NI: [8, 8],
  CR: [8, 8],
  PA: [8, 8],
  BZ: [7, 7],
  MX: [10, 10],
  US: [10, 10],
  CA: [10, 10],
  DO: [10, 10],
  PR: [10, 10],
  JM: [10, 10],
  CU: [8, 8],
  CO: [10, 10],
  VE: [10, 10],
  EC: [9, 9],
  PE: [9, 9],
  BO: [8, 8],
  CL: [9, 9],
  AR: [10, 10],
  UY: [8, 8],
  PY: [9, 9],
  BR: [10, 11],
  ES: [9, 9],
  FR: [9, 9],
  IT: [9, 11],
  DE: [10, 11],
  GB: [10, 10],
  PT: [9, 9],
  NL: [9, 9],
  CH: [9, 9],
  SE: [9, 9],
  NO: [8, 8],
  BE: [9, 9],
  IE: [9, 9],
  AU: [9, 9],
  NZ: [8, 10],
  JP: [10, 10],
  KR: [9, 10],
  CN: [11, 11],
  IN: [10, 10],
  IL: [9, 9],
  AE: [9, 9],
  ZA: [9, 9],
  PH: [10, 10],
  TW: [9, 9],
  SG: [8, 8],
  RU: [10, 10],
  TR: [10, 10],
};

const RANGO_POR_DEFECTO: [number, number] = [7, 12];

export function rangoTelefono(codigoPais: string): { min: number; max: number } {
  const [min, max] = LARGOS[codigoPais] ?? RANGO_POR_DEFECTO;
  return { min, max };
}

/** Deja solo dígitos y corta al largo máximo del país. */
export function limpiarTelefono(codigoPais: string, valor: string): string {
  return valor.replace(/\D/g, '').slice(0, rangoTelefono(codigoPais).max);
}

/** true si el número (solo dígitos) tiene un largo permitido para ese país. */
export function telefonoPaisValido(codigoPais: string, digitos: string): boolean {
  const { min, max } = rangoTelefono(codigoPais);
  return /^\d+$/.test(digitos) && digitos.length >= min && digitos.length <= max;
}

/** Texto para mostrar al usuario: "8 dígitos" o "9 a 10 dígitos". */
export function textoLargoTelefono(codigoPais: string): string {
  const { min, max } = rangoTelefono(codigoPais);
  return min === max ? `${min} dígitos` : `${min} a ${max} dígitos`;
}

/** Busca el país por su código ('SV'). Si no existe o viene vacío, devuelve El Salvador. */
export function paisPorCodigo(codigo: string | null | undefined): Pais {
  return PAISES.find((p) => p.codigo === codigo) ?? PAISES[0];
}