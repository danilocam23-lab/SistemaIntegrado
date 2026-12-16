// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/** Rol sin tipo de contratación ni valores económicos (personal del cliente). */
export const ROL_SIN_CONTRATACION = 'LT_EPM'

/**
 * Paleta CATEGÓRICA (identidad, no estado): tonos oscuros con buen contraste para texto
 * blanco, sin verde/ámbar/rojo. El chip lleva siempre el nombre escrito, para no depender
 * solo del color. La lista de roles vive solo en Configuración; aquí solo se colorea.
 */
const PALETA_ROLES = [
  '#1e5fa8', // 1 azul marca
  '#7c3aed', // 2 violeta
  '#0e7490', // 3 cian oscuro
  '#a21caf', // 4 fucsia oscuro
  '#334155', // 5 pizarra
  '#4338ca', // 6 índigo
  '#57534e', // 7 piedra
  '#5b21b6', // 8 violeta profundo
  '#0369a1', // 9 azul cielo oscuro
  '#86198f', // 10 ciruela
  '#155e75', // 11 petróleo
  '#3730a3', // 12 azul noche
]

const COLOR_SIN_ROL = '#64748b'

/** Hash estable (FNV-1a) del nombre del rol. */
function hashTexto(texto: string): number {
  let h = 2166136261
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Lista de roles de Configuración (`/personas/roles`), en su orden. */
let rolesConfigurados: string[] = []

/** Registra la lista de Configuración; el color de cada rol sale de su posición. */
export function establecerRolesConfigurados(lista: string[]): void {
  rolesConfigurados = lista
}

/**
 * Color por posición del rol en la lista de Configuración (los primeros 12 nunca se
 * repiten). Un rol que ya no está en la lista cae a un color determinista por hash.
 */
export function colorRol(rol: string | null | undefined): string {
  if (!rol) return COLOR_SIN_ROL
  const i = rolesConfigurados.indexOf(rol)
  if (i >= 0) return PALETA_ROLES[i % PALETA_ROLES.length]
  return PALETA_ROLES[hashTexto(rol.trim().toUpperCase()) % PALETA_ROLES.length]
}

/** Borde punteado solo para el personal del cliente (sin contratación). */
export function bordePunteado(rol: string | null | undefined): boolean {
  return rol === ROL_SIN_CONTRATACION
}

/** Texto del chip: el rol tal cual. */
export function etiquetaRol(rol: string | null | undefined): string {
  return rol || 'Sin rol'
}
