// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useMemo, useRef, useState } from 'react'
import client from '../../api/client'
import type { PersonaCargaEquipo, RespuestaCargaEquipo } from '../asignaciones/tipos'

/** Peticiones simultáneas máximas: con el preset "todo" pueden ser decenas de meses. */
const MAX_CONCURRENTES = 4

type CargaMes = Map<string, PersonaCargaEquipo>

/**
 * Carga del equipo (`GET /asignaciones/carga?mes=YYYY-MM`) de varios meses. Cachea por
 * aplicación activa y mes, limita la concurrencia y no reintenta en bucle un mes que falló
 * (`error` queda activo y la pantalla no debe mostrar cifras parciales). Una respuesta tardía
 * de otra aplicación nunca se mezcla: la clave de caché incluye la aplicación.
 */
export function useCargaPorMeses(meses: string[], activa: string | null | undefined) {
  const [cache, setCache] = useState<Record<string, CargaMes>>({})
  const [fallidos, setFallidos] = useState<Record<string, true>>({})
  const enVuelo = useRef(new Set<string>())

  const faltantes = useMemo(
    () => meses.filter((mes) => {
      const clave = `${activa ?? ''}|${mes}`
      return !(clave in cache) && !(clave in fallidos)
    }),
    [meses, cache, fallidos, activa],
  )
  const faltantesKey = faltantes.join(',')

  // Cada pasada lanza solo los cupos libres (tope global MAX_CONCURRENTES, también entre
  // aplicaciones o meses ya deseleccionados). Al terminar una petición cambia `cache` o
  // `fallidos`, lo que relanza el efecto y ocupa el cupo liberado. `enVuelo` se marca de forma
  // síncrona, así el doble montaje de StrictMode no duplica peticiones.
  useEffect(() => {
    const libres = MAX_CONCURRENTES - enVuelo.current.size
    const pendientes = faltantes
      .filter((mes) => !enVuelo.current.has(`${activa ?? ''}|${mes}`))
      .slice(0, Math.max(0, libres))
    for (const mes of pendientes) {
      const clave = `${activa ?? ''}|${mes}`
      enVuelo.current.add(clave)
      client
        .get<RespuestaCargaEquipo>('/asignaciones/carga', { params: { mes } })
        .then((r) => {
          if (!r.data || !Array.isArray(r.data.personas)) throw new Error('Respuesta inesperada')
          const mapa: CargaMes = new Map(r.data.personas.map((p) => [p.persona_id, p]))
          enVuelo.current.delete(clave)
          setCache((previo) => ({ ...previo, [clave]: mapa }))
        })
        .catch(() => {
          enVuelo.current.delete(clave)
          setFallidos((previo) => ({ ...previo, [clave]: true }))
        })
    }
    // `faltantes` se deriva de faltantesKey; evita relanzar por cambios de identidad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faltantesKey, activa, cache, fallidos])

  const cargaPorMes = useMemo(() => {
    const mapa = new Map<string, CargaMes>()
    for (const mes of meses) {
      const carga = cache[`${activa ?? ''}|${mes}`]
      if (carga) mapa.set(mes, carga)
    }
    return mapa
  }, [meses, cache, activa])

  const error = meses.some((mes) => `${activa ?? ''}|${mes}` in fallidos)

  return { cargaPorMes, cargando: faltantes.length > 0 && !error, error }
}
