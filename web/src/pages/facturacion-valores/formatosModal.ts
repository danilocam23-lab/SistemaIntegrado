// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/** Filas a partir de las cuales los modales ofrecen exportar a Excel. */
export const UMBRAL_EXPORTAR = 15

/** dd/mm/aaaa a partir de la parte de fecha del ISO. */
export function formatoFecha(valor: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'
}

export const formatoHoras = (h: number) =>
  h.toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
