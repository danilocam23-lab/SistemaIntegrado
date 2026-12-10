// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useState } from 'react'
import client from '../../api/client'
import { CLAVE_USUARIO_ESQUEMA } from '../../components/azure/useConfigPersonaAzure'

export interface TareaAzurePersona {
  azdo_id: number
  titulo: string | null
  tipo: string | null
  estado: string | null
  completed_work: number
  original_estimate: number
  remaining_work: number
  fecha_inicio: string | null
  /** Fecha fin (define el mes de la tarea); `null` = se usa la de inicio. */
  fecha_fin?: string | null
  iteration_path?: string | null
  url: string | null
  feature_id: number | null
  feature_titulo: string | null
}

/** Qué tareas pedir: las de una persona en un mes, y opcionalmente solo las de una Feature o las sin Feature. */
export interface ConsultaTareas {
  mes: string
  email: string
  featureId?: number
  sinFeature?: boolean
}

const claveDe = (c: ConsultaTareas | null) =>
  c ? `${c.mes}|${c.email}|${c.featureId ?? ''}|${c.sinFeature ? 'sf' : ''}` : ''

/**
 * Carga bajo demanda del detalle de tareas de Azure DevOps de una persona. Con `consulta` en
 * `null` no hace nada; al recibir una se consulta y se ignoran las respuestas de consultas
 * anteriores (cierre del modal o cambio de fila).
 */
export function useTareasPorPersona(consulta: ConsultaTareas | null) {
  const [tareas, setTareas] = useState<TareaAzurePersona[]>([])
  const [error, setError] = useState('')
  const [claveResuelta, setClaveResuelta] = useState('')
  const clave = claveDe(consulta)

  useEffect(() => {
    if (!consulta) {
      setClaveResuelta('')
      setTareas([])
      return
    }
    let cancelado = false
    const params = new URLSearchParams({ mes: consulta.mes, email: consulta.email, target: 'hitss' })
    if (consulta.featureId !== undefined) params.set('feature_id', String(consulta.featureId))
    else if (consulta.sinFeature) params.set('sin_feature', 'true')
    const usuarioId = window.localStorage.getItem(CLAVE_USUARIO_ESQUEMA)
    if (usuarioId) params.set('usuario_id', usuarioId)
    setError('')
    client
      .get<TareaAzurePersona[]>(`/azdo/esquema/tareas-por-persona?${params.toString()}`)
      .then((r) => {
        if (cancelado) return
        setTareas(Array.isArray(r.data) ? r.data : [])
        setClaveResuelta(clave)
      })
      .catch(() => {
        if (cancelado) return
        setTareas([])
        setError('No fue posible cargar el detalle de tareas de Azure DevOps')
        setClaveResuelta(clave)
      })
    return () => { cancelado = true }
    // `consulta` se resume en `clave`.
  }, [clave])

  return {
    tareas,
    cargando: consulta !== null && claveResuelta !== clave,
    error,
  }
}
