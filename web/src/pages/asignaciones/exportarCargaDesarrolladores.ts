// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import * as XLSX from 'xlsx'
import { analitica } from '../../analitica'
import type { FilaDesarrollador } from './calculoDesarrolladores'

/** Fila de la tabla «Carga por desarrollador» ya ordenada, con las cifras derivadas que ahí se muestran. */
export interface FilaExportableCarga {
  fila: FilaDesarrollador
  capacidadMes: number
  /** Azure − capacidad del mes; `null` si no aplica. */
  diferencia: number | null
}

const redondear = (n: number) => Math.round(n * 100) / 100

/**
 * Exporta a Excel la tabla de carga por desarrollador: hoja «Carga» (la tabla tal como se ve, mismo orden)
 * y hoja «Detalle» (una fila por persona + Feature, lo que despliega cada fila).
 */
export function exportarCargaDesarrolladoresExcel(filas: FilaExportableCarga[], mes: string): void {
  const carga: Record<string, string | number>[] = filas.map(  ({ fila: f, capacidadMes, diferencia }) => ({
    Desarrollador: f.persona.nombre + (f.persona.email ? '' : ' (sin correo)'),
    Tareas: f.persona.email ? f.items : '—',
    'Horas Azure del mes': f.persona.email ? redondear(f.horas) : '—',
      'Capacidad del mes (h)': capacidadMes > 0 ? redondear(capacidadMes) : '—',
    'Azure − capacidad (h)': diferencia === null ? '—' : redondear(diferencia),
    'WO vencidas': f.persona.carga?.wo_vencidas ?? 0,
  }))
  const totalCapacidad = filas.reduce((s, x) =>   s + x.capacidadMes, 0)
  carga.push({
    Desarrollador: `Total · ${filas.length} persona${filas.length === 1 ? '' : 's'}`,
    Tareas: filas.reduce((s, x) => s + x.fila.items, 0),
    'Horas Azure del mes': redondear(filas.reduce((s, x) => s + x.fila.horas, 0)),
      'Capacidad del mes (h)': totalCapacidad > 0 ? redondear(totalCapacidad) : '—',
    'Azure − capacidad (h)': totalCapacidad > 0 ? redondear(filas.reduce((s, x) => s + (x.diferencia ?? 0), 0)) : '—',
    'WO vencidas': filas.reduce((s, x) => s + (x.fila.persona.carga?.wo_vencidas ?? 0), 0),
  })

  const detalle: Record<string, string | number>[] = filas.flatMap(({ fila: f }) =>
    f.filas.map((r) => ({
      Desarrollador: f.persona.nombre,
      'Feature ID': r.featureId ?? 'Sin Feature',
      'Código SC': r.codigoSc,
      'Requerimiento / Feature': r.tipo === 'requerimiento' ? r.requerimiento : r.descripcion,
      Tareas: r.items,
      'Horas Azure del mes': redondear(r.horas),
    })))

  const libro = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(carga), 'Carga')
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(detalle), 'Detalle')
  analitica.exportar('carga_desarrolladores_excel', () => XLSX.writeFile(libro, `carga-desarrolladores-${mes}.xlsx`))
}
