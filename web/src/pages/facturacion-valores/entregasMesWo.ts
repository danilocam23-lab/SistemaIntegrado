// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { MESES_ES } from '../../constantes'

/** Fila devuelta por GET /facturacion/entregas-mes-wo. */
export interface EntregaMesWo {
  ano: number
  mes: number
  cantidad_oc_suin: number
  horas_aprobadas: number
  cantidad_wo: number
  horas_aprobadas_wo: number
  /** OC SUIN del mes que no existen como Work Order ID en Solicitudes Fábrica. */
  cantidad_no_encontradas: number
  /** WO de Solicitudes Fábrica del mes que no aparecen como OC SUIN en WO facturadas. */
  cantidad_wo_no_facturadas: number
}

export interface FilaEntregaMesWo extends EntregaMesWo {
  clave: string
  nombreMes: string
  valorHora: number | null
  valorTotal: number | null
}

export interface TotalesEntregaMesWo {
  cantidad_oc_suin: number
  horas_aprobadas: number
  valorTotal: number
  cantidad_wo: number
  horas_aprobadas_wo: number
  cantidad_no_encontradas: number
  cantidad_wo_no_facturadas: number
}

/** Añade nombre del mes, valor hora de soporte del año y valor total (null si no hay tarifa). */
export function prepararFilasEntregaMesWo(
  datos: EntregaMesWo[],
  tarifasSoporte: Map<string, number>,
): FilaEntregaMesWo[] {
  const ordenados = [...datos].sort((a, b) => a.ano - b.ano || a.mes - b.mes)
  return ordenados.map((dato) => {
    const valorHora = tarifasSoporte.get(String(dato.ano)) ?? null
    return {
      ...dato,
      clave: `${dato.ano}-${dato.mes}`,
      nombreMes: MESES_ES[dato.mes - 1] ?? String(dato.mes),
      valorHora,
      valorTotal: valorHora === null ? null : dato.horas_aprobadas * valorHora,
    }
  })
}

export function totalesEntregaMesWo(filas: FilaEntregaMesWo[]): TotalesEntregaMesWo {
  return filas.reduce<TotalesEntregaMesWo>(
    (total, f) => ({
      cantidad_oc_suin: total.cantidad_oc_suin + f.cantidad_oc_suin,
      horas_aprobadas: total.horas_aprobadas + f.horas_aprobadas,
      valorTotal: total.valorTotal + (f.valorTotal ?? 0),
      cantidad_wo: total.cantidad_wo + f.cantidad_wo,
      horas_aprobadas_wo: total.horas_aprobadas_wo + f.horas_aprobadas_wo,
      cantidad_no_encontradas: total.cantidad_no_encontradas + f.cantidad_no_encontradas,
      cantidad_wo_no_facturadas: total.cantidad_wo_no_facturadas + f.cantidad_wo_no_facturadas,
    }),
    { cantidad_oc_suin: 0, horas_aprobadas: 0, valorTotal: 0, cantidad_wo: 0, horas_aprobadas_wo: 0, cantidad_no_encontradas: 0, cantidad_wo_no_facturadas: 0 },
  )
}
