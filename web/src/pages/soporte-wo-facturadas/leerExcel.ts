// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import * as XLSX from 'xlsx'

/** Columnas esperadas, en el orden de la tabla: etiqueta del Excel ↔ clave del API. */
export const COLUMNAS_WO_FACTURADAS = [
  { etiqueta: 'AREA', clave: 'area' },
  { etiqueta: 'OC SUIN', clave: 'oc_suin' },
  { etiqueta: 'Fecha de operación', clave: 'fecha_operacion' },
  { etiqueta: 'Pantalla', clave: 'pantalla' },
  { etiqueta: 'Tipo requerimiento', clave: 'tipo_requerimiento' },
  { etiqueta: 'Número de devoluciones', clave: 'numero_devoluciones' },
  { etiqueta: 'Aplicación', clave: 'aplicacion' },
  { etiqueta: 'Horas aprobadas', clave: 'horas_aprobadas' },
  { etiqueta: 'Acta de aceptación', clave: 'acta_aceptacion' },
  { etiqueta: 'Costo OC', clave: 'costo_oc' },
] as const

export type FilaCarga = Record<string, unknown>

export interface ResultadoHoja {
  /** Etiquetas de las columnas esperadas que no están en la hoja. */
  faltantes: string[]
  /** Filas ya mapeadas a snake_case, sin las completamente vacías. */
  filas: FilaCarga[]
}

/** Minúsculas, sin tildes, espacios colapsados y recortados. */
export function normalizarEncabezado(texto: unknown): string {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export async function leerLibro(archivo: File): Promise<XLSX.WorkBook> {
  const buffer = await archivo.arrayBuffer()
  return XLSX.read(buffer, { type: 'array', cellDates: true })
}

function aValor(v: unknown): unknown {
  if (v instanceof Date) {
    // Parte de fecha local para evitar el desfase de zona horaria al serializar.
    const p = (n: number) => String(n).padStart(2, '0')
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`
  }
  if (typeof v === 'string') {
    const t = v.trim()
    return t === '' ? null : t
  }
  return v ?? null
}

/** Valida los encabezados de una hoja y devuelve sus filas listas para enviar. */
export function analizarHoja(libro: XLSX.WorkBook, nombreHoja: string): ResultadoHoja {
  const hoja = libro.Sheets[nombreHoja]
  const matriz = hoja
    ? XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, raw: true, defval: null, blankrows: false })
    : []
  const idxEncabezado = matriz.findIndex((fila) => fila.some((c) => aValor(c) !== null))
  if (idxEncabezado < 0) {
    return { faltantes: COLUMNAS_WO_FACTURADAS.map((c) => c.etiqueta), filas: [] }
  }
  const posiciones = new Map<string, number>()
  matriz[idxEncabezado].forEach((c, i) => {
    const n = normalizarEncabezado(c)
    if (n && !posiciones.has(n)) posiciones.set(n, i)
  })
  const faltantes = COLUMNAS_WO_FACTURADAS.filter(
    (c) => !posiciones.has(normalizarEncabezado(c.etiqueta)),
  ).map((c) => c.etiqueta)
  if (faltantes.length > 0) return { faltantes, filas: [] }

  const filas: FilaCarga[] = []
  for (const fila of matriz.slice(idxEncabezado + 1)) {
    const obj: FilaCarga = {}
    for (const col of COLUMNAS_WO_FACTURADAS) {
      obj[col.clave] = aValor(fila[posiciones.get(normalizarEncabezado(col.etiqueta))!])
    }
    if (Object.values(obj).some((v) => v !== null)) filas.push(obj)
  }
  return { faltantes: [], filas }
}
