// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useEffect, useMemo, useState } from 'react'
import client from '../../api/client'
import { CLAVE_USUARIO_ESQUEMA } from '../../components/azure/useConfigPersonaAzure'
import type { Requerimiento } from '../../types'

export interface HorasAzureFeatureEntry {
  email: string | null
  original_estimate: number
  completed_work: number
  remaining_work: number
  /** Meses ('YYYY-MM') con horas de la persona en la Feature. */
  meses?: string[]
  /** Horas completadas (completed_work) de la persona en la Feature por mes ('YYYY-MM'). */
  completed_por_mes?: Record<string, number>
}

/**
 * Horas de Azure DevOps (Tasks de la Feature vinculada) para la pestaña "Por
 * Actas/Requerimientos": una sola llamada con los `id_azure_hitss` distintos
 * y no nulos presentes en `requerimientos`. Si ninguno tiene Feature
 * vinculada, no se hace fetch.
 */
export function useHorasAzurePorFeature(requerimientos: Requerimiento[]) {
  const idsUnicos = useMemo(() => {
    const set = new Set<number>()
    for (const req of requerimientos) {
      if (req.id_azure_hitss !== null) set.add(req.id_azure_hitss)
    }
    return Array.from(set)
  }, [requerimientos])

  const [horasAzurePorFeature, setHorasAzurePorFeature] = useState<Map<number, HorasAzureFeatureEntry[]>>(new Map())
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  const [intento, setIntento] = useState(0)
  /** Clave de ids cuya respuesta (o fallo) ya se resolvió: evita mostrar cifras de una consulta anterior. */
  const [claveResuelta, setClaveResuelta] = useState<string | null>(null)

  const clave = idsUnicos.join(',')

  useEffect(() => {
    if (!idsUnicos.length) {
      setHorasAzurePorFeature(new Map())
      setError('')
      setClaveResuelta(clave)
      return
    }
    let cancelado = false
    setCargando(true)
    setError('')
    const usuarioId = window.localStorage.getItem(CLAVE_USUARIO_ESQUEMA)
    const parametroUsuario = usuarioId ? `&usuario_id=${usuarioId}` : ''
    client
      .get<Record<string, HorasAzureFeatureEntry[]>>(
        `/azdo/esquema/horas-por-feature?ids=${clave}&target=hitss${parametroUsuario}`,
      )
      .then((r) => {
        if (cancelado) return
        const map = new Map<number, HorasAzureFeatureEntry[]>()
        for (const [id, entradas] of Object.entries(r.data ?? {})) {
          map.set(Number(id), Array.isArray(entradas) ? entradas : [])
        }
        setHorasAzurePorFeature(map)
      })
      .catch(() => {
        if (cancelado) return
        setHorasAzurePorFeature(new Map())
        setError('No fue posible cargar las horas de Azure DevOps')
      })
      .finally(() => {
        if (cancelado) return
        setCargando(false)
        setClaveResuelta(clave)
      })
    return () => { cancelado = true }
    // `idsUnicos` se resume en `clave`: solo se vuelve a pedir si cambian los ids o se reintenta.
  }, [clave, intento])

  const reintentar = useCallback(() => setIntento((n) => n + 1), [])

  return {
    horasAzurePorFeature,
    cargandoAzure: cargando || claveResuelta !== clave,
    errorAzure: error,
    reintentarAzure: reintentar,
  }
}
