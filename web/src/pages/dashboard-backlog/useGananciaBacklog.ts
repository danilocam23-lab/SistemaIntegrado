// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useMemo } from 'react'
import type { Persona, Requerimiento } from '../../types'
import {
  construirGananciaRequerimientos, construirPersonas, requerimientosConPersonas, totalizarGanancia,
} from '../asignaciones/calculoDesarrolladores'
import type { RequerimientoConPersonas } from '../asignaciones/calculoDesarrolladores'
import { useHorasAzurePorFeature } from '../asignaciones/useHorasAzurePorFeature'
import { useCargaPorMeses } from './useCargaPorMeses'

/**
 * Ganancia por requerimiento (horas de metodología vs. horas de Azure) de los requerimientos con
 * asignación activa vigente en AL MENOS UNO de los `periodos`, sin duplicar por id. Reutiliza las
 * personas y los requerimientos ya cargados por el dashboard; solo pide la carga por mes y las
 * horas de Azure. Sin cifras mientras carga o si algo falla.
 */
export function useGananciaBacklog(
  periodos: string[], activa: string | null | undefined, personas: Persona[], requerimientos: Requerimiento[],
) {
  const { cargaPorMes, cargando: cargandoCarga, error: errorCarga } = useCargaPorMeses(periodos, activa)
  const cargaLista = !cargandoCarga && !errorCarga

  const requerimientoPorId = useMemo(() => new Map(requerimientos.map((r) => [r.id, r])), [requerimientos])

  // La vigencia de las personas (bajas) depende del mes, por eso se calcula mes a mes.
  const items = useMemo(() => {
    const porId = new Map<string, RequerimientoConPersonas>()
    if (!cargaLista) return []
    for (const mes of periodos) {
      const carga = cargaPorMes.get(mes)
      if (!carga) continue
      for (const item of requerimientosConPersonas(construirPersonas(personas, carga, mes), requerimientoPorId)) {
        if (!porId.has(item.id)) porId.set(item.id, item)
      }
    }
    return Array.from(porId.values())
  }, [cargaLista, periodos, cargaPorMes, personas, requerimientoPorId])

  const requerimientosAzure = useMemo(
    () => items.flatMap((i) => (i.requerimiento ? [i.requerimiento] : [])),
    [items],
  )
  const { horasAzurePorFeature, cargandoAzure, errorAzure } = useHorasAzurePorFeature(requerimientosAzure)

  const filas = useMemo(
    () => construirGananciaRequerimientos(items, horasAzurePorFeature),
    [items, horasAzurePorFeature],
  )
  const total = useMemo(() => totalizarGanancia(filas), [filas])

  const error = errorCarga ? 'No fue posible cargar la carga de los meses seleccionados' : errorAzure
  return { filas, total, cargando: cargandoCarga || (cargaLista && cargandoAzure), error }
}
