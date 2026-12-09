// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/** Opción fija que se añade al final de las categorías del catálogo. */
export const CATEGORIA_OTRA = 'Otra'

export interface ErroresSeguimientoHitss {
  categorias: string
  categoriaOtra: string
}

/**
 * Reglas de cliente (espejo del 422 del backend):
 * - Categoría (≥1) obligatoria solo cuando hay Tipificación.
 * - "¿Cuál?" no vacío cuando "Otra" está entre las categorías.
 */
export function validarSeguimientoHitss(
  tipificacion: string,
  categorias: string[],
  categoriaOtra: string,
): ErroresSeguimientoHitss {
  return {
    categorias: tipificacion && categorias.length === 0
      ? 'Selecciona al menos una categoría.'
      : '',
    // Sin Tipificación, Categoría y "¿Cuál?" están ocultos: no se exige nada.
    categoriaOtra: tipificacion && categorias.includes(CATEGORIA_OTRA) && categoriaOtra.trim() === ''
      ? 'Indica cuál es la otra categoría.'
      : '',
  }
}

/** Mensaje único (primer error) o cadena vacía si todo es válido. */
export function mensajeValidacionSeguimientoHitss(
  tipificacion: string,
  categorias: string[],
  categoriaOtra: string,
): string {
  const e = validarSeguimientoHitss(tipificacion, categorias, categoriaOtra)
  return e.categorias || e.categoriaOtra
}
