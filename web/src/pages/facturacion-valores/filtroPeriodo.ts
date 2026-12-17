// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { MESES_ES } from '../../constantes'
import type { Requerimiento, Tarifa } from '../../types'
import {
  horasFacturables,
  indiceMes,
  mapaTarifasPorRamificacion,
  type FilaMesAprobacion,
} from './agruparPorMesAprobacion'
import type { FilaEntregaMesWo } from './entregasMesWo'

/** Filtro de período: '' = Todos. `ano` es '2026'; `mes` es '1'..'12'. */
export interface FiltroPeriodo {
  ano: string
  mes: string
}

export const hayFiltroPeriodo = (f: FiltroPeriodo) => f.ano !== '' || f.mes !== ''

/**
 * Mes anterior a (ano, mes). Mes 1..12. Enero devuelve Diciembre del año anterior.
 * `ano` null = sin año (solo se desfasa el mes; Enero -> Diciembre, año null).
 */
export function mesAnterior(ano: number | null, mes: number): { ano: number | null; mes: number } {
  if (mes <= 1) return { ano: ano === null ? null : ano - 1, mes: 12 }
  return { ano, mes: mes - 1 }
}

/** Entregas por mes de aprobación: año y mes tal cual de la columna (oculta 'Sin fecha' con filtro). */
export function filtrarMesAprobacion(filas: FilaMesAprobacion[], filtro: FiltroPeriodo): FilaMesAprobacion[] {
  if (!hayFiltroPeriodo(filtro)) return filas
  return filas.filter((fila) => {
    if (fila.ano === 'Sin fecha') return false
    if (filtro.ano && fila.ano !== filtro.ano) return false
    if (filtro.mes && indiceMes(fila.mes) !== Number(filtro.mes) - 1) return false
    return true
  })
}

/**
 * Entregas por mes WO: con Mes elegido se muestra el mes anterior (Enero -> Diciembre del año
 * anterior). Solo Año: ese año sin desfase.
 */
export function filtrarMesWo(filas: FilaEntregaMesWo[], filtro: FiltroPeriodo): FilaEntregaMesWo[] {
  if (!hayFiltroPeriodo(filtro)) return filas
  if (!filtro.mes) return filas.filter((f) => String(f.ano) === filtro.ano)
  const objetivo = mesAnterior(filtro.ano ? Number(filtro.ano) : null, Number(filtro.mes))
  return filas.filter((f) => f.mes === objetivo.mes && (objetivo.ano === null || f.ano === objetivo.ano))
}

/**
 * Dinero de las entregas APROBADA que caen en el período, con el MISMO criterio que la tabla
 * "Entregas por mes de aprobación": año de fecha_aprobacion (si falta, fecha_comprometida) y
 * mes de mes_aprobacion, sin desfase. Valor = horas facturables × tarifa de fábrica de ese año.
 * Sin año (con filtro) no cuenta; con filtro de mes tampoco cuenta si el mes no se reconoce.
 */
export function dineroAprobadasPeriodo(
  requerimientos: Requerimiento[],
  tarifas: Tarifa[],
  filtro: FiltroPeriodo,
): number {
  const tarifasFabrica = mapaTarifasPorRamificacion(tarifas, 'fábrica')
  let total = 0
  requerimientos.forEach((requerimiento) => {
    requerimiento.entregas?.forEach((entrega) => {
      if ((entrega.estado ?? '').trim().toUpperCase() !== 'APROBADA') return
      const fechaAprob = entrega.fecha_aprobacion?.trim() ?? ''
      const fechaComp = entrega.fecha_comprometida?.trim() ?? ''
      const fuente = /^\d{4}/.test(fechaAprob) ? fechaAprob : fechaComp
      if (!/^\d{4}/.test(fuente)) return
      const ano = fuente.slice(0, 4)
      if (filtro.ano && ano !== filtro.ano) return
      if (filtro.mes && indiceMes((entrega.mes_aprobacion ?? '').trim()) !== Number(filtro.mes) - 1) return
      const valorHora = tarifasFabrica.get(ano)
      if (valorHora === undefined) return
      total += horasFacturables(entrega) * valorHora
    })
  })
  return total
}

/** Texto de la nota de la tabla WO, o null si no hay mes elegido. */
export function notaMesWo(filtro: FiltroPeriodo): string | null {
  if (!filtro.mes) return null
  const objetivo = mesAnterior(filtro.ano ? Number(filtro.ano) : null, Number(filtro.mes))
  const nombre = MESES_ES[objetivo.mes - 1].toLowerCase()
  return objetivo.ano === null
    ? `Mostrando ${nombre} de todos los años (mes anterior al seleccionado)`
    : `Mostrando ${nombre} ${objetivo.ano} (mes anterior al seleccionado)`
}
