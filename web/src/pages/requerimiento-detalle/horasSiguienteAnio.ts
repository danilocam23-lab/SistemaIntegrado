// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

export const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
] as const

/** Nombre del mes (1–12) o '—' si no hay valor. */
export function nombreMes(mes: number | null | undefined): string {
  return mes != null && mes >= 1 && mes <= 12 ? MESES[mes - 1] : '—'
}

/** Selector vacío ('') → null; si no, número 1–12. */
export function convertirMesNoTrabajo(valor: string): number | null {
  return valor ? Number(valor) : null
}

/** Un campo vacío limpia el dato; cero y fracciones son valores válidos. */
export function convertirHorasSiguienteAnio(valor: string): number | null {
  if (!valor.trim()) return null
  const horas = Number(valor)
  if (!Number.isFinite(horas) || horas < 0) {
    throw new Error('El número de horas para el siguiente año debe ser finito y mayor o igual a cero.')
  }
  return horas
}
