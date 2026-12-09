// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useMemo } from 'react'
import { useLista } from '../../api/hooks'
import type { Persona, Requerimiento } from '../../types'
import {
  construirPersonas, filtrarPersonas, opcionesRol, opcionesSquad, promediarPorGrupo,
  requerimientosConPersonas, resumirAzure, resumirDashboard,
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

  const todas = useMemo(() => construirPersonas(lPersonas.datos, cargaServidor), [lPersonas.datos, cargaServidor])
  const personas = useMemo(() => filtrarPersonas(todas, filtros), [todas, filtros])
  const resumen = useMemo(() => resumirDashboard(personas), [personas])
  const porSquad = useMemo(() => promediarPorGrupo(personas, (p) => p.squads), [personas])
  const porRol = useMemo(() => promediarPorGrupo(personas, (p) => [p.rol]), [personas])
  const opcionesSquads = useMemo(() => opcionesSquad(todas), [todas])
  const opcionesRoles = useMemo(() => opcionesRol(todas), [todas])

  const requerimientoPorId = useMemo(() => {
    const mapa = new Map<string, Requerimiento>()
    for (const req of lRequerimientos.datos) mapa.set(req.id, req)
    return mapa
  }, [lRequerimientos.datos])

  const requerimientos = useMemo(
    () => requerimientosConPersonas(personas, requerimientoPorId),
    [personas, requerimientoPorId],
  )
  const requerimientosAzure = useMemo(
    () => requerimientos.flatMap((r) => (r.requerimiento ? [r.requerimiento] : [])),
    [requerimientos],
  )
  const { horasAzurePorFeature, cargandoAzure, errorAzure, reintentarAzure } =
    useHorasAzurePorFeature(requerimientosAzure)
  const azure = useMemo(
    () => resumirAzure(requerimientos, horasAzurePorFeature),
    [requerimientos, horasAzurePorFeature],
  )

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
    porSquad,
    porRol,
    opcionesSquads,
    opcionesRoles,
    requerimientos,
    azure,
    cargandoAzure,
    errorAzure,
    woSinPersona,
    recargar,
  }
}
