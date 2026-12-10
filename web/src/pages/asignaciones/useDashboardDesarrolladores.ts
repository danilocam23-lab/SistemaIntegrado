// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useMemo } from 'react'
import { useLista } from '../../api/hooks'
import type { Acta, Persona, Requerimiento } from '../../types'
import {
  construirGananciaActas, construirPersonas, filtrarPersonas, filtrarRequerimientosPorActa, horasAzureMesPorPersona,
  opcionesActa, opcionesRol, promediarPorGrupo, requerimientosConPersonas, requerimientosSinFeature,
  resumirDashboard,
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
  const lActas = useLista<Acta>('/actas')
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
  const porRol = useMemo(() => promediarPorGrupo(personas, (p) => [p.rol]), [personas])
  const opcionesRoles = useMemo(() => opcionesRol(todas), [todas])
  const opcionesActas = useMemo(() => opcionesActa(lActas.datos, lRequerimientos.datos), [lActas.datos, lRequerimientos.datos])

  // Requerimientos activos vigentes de TODAS las personas filtradas (base de las horas Azure por persona).
  const requerimientosPersonas = useMemo(
    () => requerimientosConPersonas(personas, requerimientoPorId),
    [personas, requerimientoPorId],
  )
  // Con el filtro de actas, listas y tabla muestran solo los requerimientos de esas actas.
  const requerimientos = useMemo(
    () => filtrarRequerimientosPorActa(requerimientosPersonas, filtros.actas),
    [requerimientosPersonas, filtros.actas],
  )
  const requerimientosAzure = useMemo(
    () => requerimientosPersonas.flatMap((r) => (r.requerimiento ? [r.requerimiento] : [])),
    [requerimientosPersonas],
  )
  const { horasAzurePorFeature, cargandoAzure, errorAzure, reintentarAzure } =
    useHorasAzurePorFeature(requerimientosAzure)

  const horasAzurePorPersona = useMemo(
    () => horasAzureMesPorPersona(personas, requerimientoPorId, horasAzurePorFeature, mes),
    [personas, requerimientoPorId, horasAzurePorFeature, mes],
  )
  const resumen = useMemo(() => resumirDashboard(personas, horasAzurePorPersona), [personas, horasAzurePorPersona])
  /** Personas sin horas trabajadas en Azure en el mes. */
  const personasSinHorasAzure = useMemo(
    () => personas.filter((p) => (horasAzurePorPersona.get(p.id) ?? 0) <= 0),
    [personas, horasAzurePorPersona],
  )
  const sinFeature = useMemo(() => requerimientosSinFeature(requerimientos), [requerimientos])
  const gananciaActas = useMemo(
    () => construirGananciaActas(requerimientos, horasAzurePorFeature, filtros.actas),
    [requerimientos, horasAzurePorFeature, filtros.actas],
  )

  const { recargar: recargarPersonas } = lPersonas
  const { recargar: recargarReqs } = lRequerimientos
  const { recargar: recargarActas } = lActas
  const recargar = useCallback(() => {
    recargarPersonas()
    recargarReqs()
    recargarActas()
    recargarCarga()
    reintentarAzure()
  }, [recargarPersonas, recargarReqs, recargarActas, recargarCarga, reintentarAzure])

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
    porRol,
    opcionesRoles,
    opcionesActas,
    requerimientos,
    sinFeature,
    gananciaActas,
    personasSinHorasAzure,
    cargandoAzure,
    errorAzure,
    woSinPersona,
    recargar,
  }
}
