// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useMemo } from 'react'
import { useLista } from '../../api/hooks'
import type { Persona, Requerimiento } from '../../types'
import {
  construirCargaDesarrolladores, construirGananciaRequerimientos, construirPersonas, filtrarPersonas,
  filtrarRequerimientos, opcionesCodigoSc, opcionesRequerimiento, opcionesRol, requerimientosConPersonas,
  requerimientosSinFeature, resumirDashboard, totalizarGanancia,
} from './calculoDesarrolladores'
import type { FiltrosDashboard } from './calculoDesarrolladores'
import { useCargaEquipo } from './useCargaEquipo'
import { useHorasAzurePorFeature } from './useHorasAzurePorFeature'

/**
 * Datos del dashboard de desarrolladores para la aplicación activa: personas,
 * requerimientos, carga del mes y horas de Azure por Feature, con los filtros
 * ya aplicados. No hace fetch propio: reutiliza los hooks de Asignaciones.
 */
export function useDashboardDesarrolladores(mes: string, filtros: FiltrosDashboard) {
  const lPersonas = useLista<Persona>('/personas')
  const lRequerimientos = useLista<Requerimiento>('/requerimientos?resumen=true')
  const { cargaServidor, woSinPersona, errorCarga, cargandoCarga, recargarCarga } = useCargaEquipo(mes)

  const requerimientoPorId = useMemo(() => {
    const mapa = new Map<string, Requerimiento>()
    for (const req of lRequerimientos.datos) mapa.set(req.id, req)
    return mapa
  }, [lRequerimientos.datos])

  const todas = useMemo(() => construirPersonas(lPersonas.datos, cargaServidor), [lPersonas.datos, cargaServidor])
  const personas = useMemo(
    () => filtrarPersonas(todas, filtros, requerimientoPorId),
    [todas, filtros, requerimientoPorId],
  )
  const opcionesRoles = useMemo(() => opcionesRol(todas), [todas])
  const opcionesCodigosSc = useMemo(() => opcionesCodigoSc(lRequerimientos.datos), [lRequerimientos.datos])
  const opcionesRequerimientos = useMemo(() => opcionesRequerimiento(lRequerimientos.datos), [lRequerimientos.datos])

  // Requerimientos activos vigentes de TODAS las personas filtradas (base de las horas Azure por persona).
  const requerimientosPersonas = useMemo(
    () => requerimientosConPersonas(personas, requerimientoPorId),
    [personas, requerimientoPorId],
  )
  // Con los filtros de código SC / requerimiento, listas y tabla muestran solo esos requerimientos.
  const requerimientos = useMemo(
    () => filtrarRequerimientos(requerimientosPersonas, filtros),
    [requerimientosPersonas, filtros],
  )
  const requerimientosAzure = useMemo(
    () => requerimientosPersonas.flatMap((r) => (r.requerimiento ? [r.requerimiento] : [])),
    [requerimientosPersonas],
  )
  const { horasAzurePorFeature, cargandoAzure, errorAzure, reintentarAzure } =
    useHorasAzurePorFeature(requerimientosAzure)

  const cargaDesarrolladores = useMemo(
    () => construirCargaDesarrolladores(personas, requerimientoPorId, horasAzurePorFeature, mes),
    [personas, requerimientoPorId, horasAzurePorFeature, mes],
  )
  const horasAzurePorPersona = useMemo(
    () => new Map(cargaDesarrolladores.map((f) => [f.persona.id, f.horas])),
    [cargaDesarrolladores],
  )
  const resumen = useMemo(() => resumirDashboard(personas, horasAzurePorPersona), [personas, horasAzurePorPersona])
  /** Personas sin horas trabajadas en Azure en el mes. */
  const personasSinHorasAzure = useMemo(
    () => cargaDesarrolladores.filter((f) => f.horas <= 0).map((f) => f.persona),
    [cargaDesarrolladores],
  )
  const sinFeature = useMemo(() => requerimientosSinFeature(requerimientos), [requerimientos])
  const gananciaRequerimientos = useMemo(
    () => construirGananciaRequerimientos(requerimientos, horasAzurePorFeature),
    [requerimientos, horasAzurePorFeature],
  )
  const totalGanancia = useMemo(() => totalizarGanancia(gananciaRequerimientos), [gananciaRequerimientos])

  const { recargar: recargarPersonas } = lPersonas
  const { recargar: recargarReqs } = lRequerimientos
  const recargar = useCallback(() => {
    recargarPersonas()
    recargarReqs()
    recargarCarga()
    reintentarAzure()
  }, [recargarPersonas, recargarReqs, recargarCarga, reintentarAzure])

  return {
    cargando: lPersonas.cargando || lRequerimientos.cargando || cargandoCarga,
    errores: [
      lPersonas.error && 'personas',
      lRequerimientos.error && 'requerimientos',
      errorCarga && 'carga del mes',
    ].filter((e): e is string => typeof e === 'string' && e !== ''),
    detalleErrorCarga: errorCarga,
    todas,
    personas,
    resumen,
    opcionesRoles,
    opcionesCodigosSc,
    opcionesRequerimientos,
    requerimientos,
    sinFeature,
    gananciaRequerimientos,
    totalGanancia,
    cargaDesarrolladores,
    personasSinHorasAzure,
    cargandoAzure,
    errorAzure,
    woSinPersona,
    recargar,
  }
}
