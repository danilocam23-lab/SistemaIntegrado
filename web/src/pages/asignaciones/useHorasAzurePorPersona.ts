// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useEffect, useState } from 'react'
import client from '../../api/client'
import { CLAVE_USUARIO_ESQUEMA } from '../../components/azure/useConfigPersonaAzure'

export interface HorasAzurePorFeaturePersona {
  /** `null` = Tasks/Bugs sin Feature (soporte y otras tareas). */
  feature_id: number | null
  titulo: string | null
  completed_work: number
  items: number
}

export interface HorasAzurePersona {
  email: string
  completed_work: number
  items: number
  por_feature: HorasAzurePorFeaturePersona[]
}

const normalizarEmail = (email: string | null | undefined) => (email ?? '').trim().toLowerCase()

/**
 * Horas de Azure DevOps del mes por persona (correo): TODAS las Tasks/Bugs del mes, con y sin
 * Feature, desglosadas por Feature. Ignora respuestas de consultas anteriores (cambio de mes o
 * reintento) y no expone cifras mientras la consulta vigente no se haya resuelto.
 */
export function useHorasAzurePorPersona(mes: string) {
  const [horasPorEmail, setHorasPorEmail] = useState<Map<string, HorasAzurePersona>>(new Map())
  const [error, setError] = useState('')
  const [intento, setIntento] = useState(0)
  /** Consulta (mes + intento) ya resuelta, con éxito o con fallo. */
  const [claveResuelta, setClaveResuelta] = useState<string | null>(null)
  const clave = `${mes}#${intento}`

  useEffect(() => {
    let cancelado = false
    setError('')
    const usuarioId = window.localStorage.getItem(CLAVE_USUARIO_ESQUEMA)
    const parametroUsuario = usuarioId ? `&usuario_id=${usuarioId}` : ''
    client
      .get<HorasAzurePersona[]>(`/azdo/esquema/horas-por-persona?mes=${mes}&target=hitss${parametroUsuario}`)
      .then((r) => {
        if (cancelado) return
        const mapa = new Map<string, HorasAzurePersona>()
        for (const entrada of Array.isArray(r.data) ? r.data : []) {
          const email = normalizarEmail(entrada.email)
          const previa = mapa.get(email)
          if (!previa) {
            mapa.set(email, { ...entrada, email, por_feature: entrada.por_feature ?? [] })
          } else {
            // Mismo correo repetido (mayúsculas distintas): se suman.
            previa.completed_work += entrada.completed_work
            previa.items += entrada.items
            previa.por_feature = [...previa.por_feature, ...(entrada.por_feature ?? [])]
          }
        }
        setHorasPorEmail(mapa)
        setClaveResuelta(clave)
      })
      .catch(() => {
        if (cancelado) return
        setHorasPorEmail(new Map())
        setError('No fue posible cargar las horas de Azure DevOps por persona')
        setClaveResuelta(clave)
      })
    return () => { cancelado = true }
  }, [mes, intento, clave])

  const reintentar = useCallback(() => setIntento((n) => n + 1), [])

  return {
    horasPorEmail,
    cargandoHorasPersona: claveResuelta !== clave,
    errorHorasPersona: error,
    reintentarHorasPersona: reintentar,
  }
}
