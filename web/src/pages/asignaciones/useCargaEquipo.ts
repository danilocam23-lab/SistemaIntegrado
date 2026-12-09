// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useEffect, useMemo, useState } from 'react'
import client from '../../api/client'
import { useAplicacion } from '../../context/AplicacionContext'
import type { PersonaCargaEquipo, RespuestaCargaEquipo } from './tipos'

/**
 * Carga del equipo en un mes (`GET /asignaciones/carga?mes=YYYY-MM`): % de
 * requerimientos, sin requerimiento y WO por persona, con el detalle por
 * asignación y por WO. Recarga al cambiar el mes o la aplicación activa, y bajo
 * demanda con `recargarCarga` (tras escribir asignaciones).
 *
 * Si falla (incluido un 404 por backend sin desplegar) `errorCarga` trae el
 * mensaje y `respuesta` queda en `null`: la pantalla cae al cálculo local.
 * Al recargar el mismo mes no se limpia (no parpadea); al cambiar de mes o de
 * aplicación sí, hasta que llegue la respuesta nueva (`cargaServidor` = `null`).
 */
export function useCargaEquipo(mes: string) {
  const { activa } = useAplicacion()
  // La respuesta guarda el mes y la aplicación a los que pertenece: si no coinciden con
  // los actuales se ignora, para no mostrar cifras de otro mes con la etiqueta del nuevo.
  const [guardada, setGuardada] = useState<{ mes: string; activa: string; datos: RespuestaCargaEquipo } | null>(null)
  const respuesta = guardada && guardada.mes === mes && guardada.activa === activa ? guardada.datos : null
  const [errorCarga, setErrorCarga] = useState('')
  const [intento, setIntento] = useState(0)
  const [cargandoCarga, setCargandoCarga] = useState(true)

  useEffect(() => {
    let vigente = true
    setErrorCarga('')
    setCargandoCarga(true)
    client
      .get<RespuestaCargaEquipo>('/asignaciones/carga', { params: { mes } })
      .then((r) => {
        if (!vigente) return
        setCargandoCarga(false)
        const datos = r.data
        if (datos && Array.isArray(datos.personas)) {
          setGuardada({ mes, activa, datos })
        } else {
          setGuardada(null)
          setErrorCarga('Respuesta inesperada de la carga del mes')
        }
      })
      .catch(() => {
        if (!vigente) return
        setCargandoCarga(false)
        setGuardada(null)
        setErrorCarga('No fue posible cargar la carga del mes')
      })
    return () => {
      vigente = false
    }
  }, [mes, activa, intento])

  const recargarCarga = useCallback(() => setIntento((n) => n + 1), [])

  const cargaPorPersona = useMemo(() => {
    if (!respuesta) return null
    const mapa = new Map<string, PersonaCargaEquipo>()
    for (const persona of respuesta.personas) mapa.set(persona.persona_id, persona)
    return mapa
  }, [respuesta])

  return {
    cargaServidor: cargaPorPersona,
    woSinPersona: respuesta ? respuesta.wo_sin_persona : null,
    errorCarga,
    cargandoCarga,
    recargarCarga,
  }
}
