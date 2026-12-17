// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useEffect, useMemo, useState } from 'react'
import client from '../../api/client'
import { mensajeError } from '../../api/hooks'
import type { FilaCarga } from './leerExcel'
import { normalizarEncabezado } from './leerExcel'

type Origen = 'guardada' | 'nombre' | null

interface RespuestaResolver {
  valor: string
  valor_normalizado: string
  aplicacion_codigo: string | null
  aplicacion_nombre: string | null
  origen: Origen
}

export interface FilaHomologacion {
  valor: string
  /** Squad elegido ('' = sin asignar). */
  codigo: string
  origen: Origen
  filas: number
}

/** Valores distintos no vacíos de la columna Aplicación, con su número de filas. */
function contarValores(filas: FilaCarga[]): Map<string, number> {
  const mapa = new Map<string, number>()
  for (const f of filas) {
    const v = f.aplicacion === null || f.aplicacion === undefined ? '' : String(f.aplicacion).trim()
    if (v) mapa.set(v, (mapa.get(v) ?? 0) + 1)
  }
  return mapa
}

/** Extrae `sin_homologar` de un error 422 de /carga (en la raíz o dentro de `detail`). */
export function extraerSinHomologar(err: unknown): string[] | null {
  const data = (err as { response?: { data?: { sin_homologar?: unknown; detail?: unknown } } })
    ?.response?.data
  const det = data?.detail as { sin_homologar?: unknown } | undefined
  const lista = data?.sin_homologar ?? (det && !Array.isArray(det) ? det.sin_homologar : undefined)
  return Array.isArray(lista) ? lista.map(String) : null
}

/**
 * Homologa los valores de la columna Aplicación del Excel a squads.
 * Resuelve contra el backend al cambiar las filas y expone la selección editable.
 */
export function useHomologacionAplicaciones(filas: FilaCarga[]) {
  const conteo = useMemo(() => contarValores(filas), [filas])
  const clave = useMemo(() => [...conteo.keys()].sort().join('\u0000'), [conteo])
  const [original, setOriginal] = useState<Record<string, { codigo: string; origen: Origen }>>({})
  const [seleccion, setSeleccion] = useState<Record<string, string>>({})
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const valores = clave ? clave.split('\u0000') : []
    setOriginal({})
    setSeleccion({})
    setError('')
    if (valores.length === 0) {
      setCargando(false)
      return
    }
    let cancelado = false
    setCargando(true)
    client
      .post<RespuestaResolver[]>('/wo-facturadas/homologaciones/resolver', { valores })
      .then((r) => {
        if (cancelado) return
        const orig: Record<string, { codigo: string; origen: Origen }> = {}
        for (const x of r.data) orig[x.valor] = { codigo: x.aplicacion_codigo ?? '', origen: x.origen }
        for (const v of valores) orig[v] ??= { codigo: '', origen: null }
        setOriginal(orig)
        setSeleccion(Object.fromEntries(Object.entries(orig).map(([v, o]) => [v, o.codigo])))
      })
      .catch((e) => {
        if (!cancelado) setError(mensajeError(e))
      })
      .finally(() => {
        if (!cancelado) setCargando(false)
      })
    return () => {
      cancelado = true
    }
  }, [clave])

  const filasTabla: FilaHomologacion[] = useMemo(
    () =>
      [...conteo.entries()]
        .filter(([v]) => v in original)
        .map(([valor, n]) => ({
          valor,
          codigo: seleccion[valor] ?? '',
          origen: original[valor].origen,
          filas: n,
        })),
    [conteo, original, seleccion],
  )

  const nuevos = filasTabla.filter((f) => f.origen === null).length
  const sinSquad = filasTabla.some((f) => !f.codigo)
  /** Bloquea la carga mientras se resuelve, si falló o si algún valor no tiene squad. */
  const bloqueada = conteo.size > 0 && (cargando || !!error || sinSquad || filasTabla.length === 0)

  const elegir = useCallback((valor: string, codigo: string) => {
    setSeleccion((s) => ({ ...s, [valor]: codigo }))
  }, [])

  /** Guarda las homologaciones nuevas o cambiadas respecto a lo resuelto. */
  async function guardar(): Promise<void> {
    const cambios = filasTabla
      .filter((f) => f.codigo && (f.origen !== 'guardada' || f.codigo !== original[f.valor].codigo))
      .map((f) => ({ valor: f.valor, aplicacion_codigo: f.codigo }))
    if (cambios.length === 0) return
    await client.put('/wo-facturadas/homologaciones', { homologaciones: cambios })
    setOriginal((o) => {
      const sig = { ...o }
      for (const c of cambios) sig[c.valor] = { codigo: c.aplicacion_codigo, origen: 'guardada' }
      return sig
    })
  }

  /** Vuelve a marcar como Nuevos los valores que el backend rechazó por no estar homologados. */
  function marcarNuevos(valores: string[]) {
    const objetivo = new Set(valores.map(normalizarEncabezado))
    const afectados = [...conteo.keys()].filter(
      (v) => valores.includes(v) || objetivo.has(normalizarEncabezado(v)),
    )
    if (afectados.length === 0) return
    setOriginal((o) => {
      const sig = { ...o }
      for (const v of afectados) sig[v] = { codigo: '', origen: null }
      return sig
    })
    setSeleccion((s) => {
      const sig = { ...s }
      for (const v of afectados) sig[v] = ''
      return sig
    })
  }

  return {
    filas: filasTabla,
    visible: conteo.size > 0,
    cargando,
    error,
    nuevos,
    bloqueada,
    elegir,
    guardar,
    marcarNuevos,
  }
}
