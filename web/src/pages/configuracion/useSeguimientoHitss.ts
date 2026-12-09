// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { analitica } from '../../analitica'
import client from '../../api/client'
import { mensajeError, useLista } from '../../api/hooks'
import { useAplicacion } from '../../context/AplicacionContext'
import type { SeguimientoHitssCategoria } from './tipos'

export function useSeguimientoHitss() {
  const { datos: filas, cargando, error, recargar } =
    useLista<SeguimientoHitssCategoria>('/seguimiento-hitss-categorias')
  const { activa, modoConsolidado } = useAplicacion()
  const [modalAbierto, setModalAbierto] = useState(false)
  const [editando, setEditando] = useState<SeguimientoHitssCategoria | null>(null)
  const [categoria, setCategoria] = useState('')
  const [ejemploReal, setEjemploReal] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [avisoModal, setAvisoModal] = useState('')
  const [aviso, setAviso] = useState('')

  // El endpoint depende de la aplicación activa (X-Aplicacion): se recarga al cambiarla.
  const primeraCarga = useRef(true)
  useEffect(() => {
    if (primeraCarga.current) { primeraCarga.current = false; return }
    recargar()
  }, [activa, recargar])

  function abrirCrear() {
    setEditando(null); setCategoria(''); setEjemploReal(''); setAvisoModal(''); setModalAbierto(true)
  }
  function abrirEditar(fila: SeguimientoHitssCategoria) {
    setEditando(fila); setCategoria(fila.categoria); setEjemploReal(fila.ejemplo_real ?? '')
    setAvisoModal(''); setModalAbierto(true)
  }
  function cerrarModal() {
    if (guardando) return
    setModalAbierto(false)
  }

  function mensajeGuardado(err: unknown): string {
    const estado = (err as { response?: { status?: number } })?.response?.status
    if (estado === 409) return 'Ya existe una categoría con ese nombre.'
    if (estado === 422) return 'La categoría no puede estar vacía.'
    return mensajeError(err)
  }

  async function guardar(e?: FormEvent): Promise<void> {
    e?.preventDefault()
    if (modoConsolidado || guardando) return
    if (!categoria.trim()) { setAvisoModal('La categoría no puede estar vacía.'); return }
    setGuardando(true); setAvisoModal('')
    const cuerpo = { categoria: categoria.trim(), ejemplo_real: ejemploReal }
    const confirmarFormulario = editando ? null : analitica.prepararEnvioFormulario('seguimiento_hitss_categoria')
    try {
      if (editando) await client.put(`/seguimiento-hitss-categorias/${editando.id}`, cuerpo)
      else await client.post('/seguimiento-hitss-categorias', cuerpo)
      confirmarFormulario?.()
      setModalAbierto(false); setAviso(''); recargar()
    } catch (err) { setAvisoModal(mensajeGuardado(err)) }
    finally { setGuardando(false) }
  }

  async function eliminar(fila: SeguimientoHitssCategoria): Promise<void> {
    if (modoConsolidado) return
    if (!window.confirm(`¿Eliminar la categoría "${fila.categoria}"? Esta acción no se puede deshacer.`)) return
    setAviso('')
    try {
      await client.delete(`/seguimiento-hitss-categorias/${fila.id}`)
      recargar()
    } catch (err) { setAviso(mensajeError(err)) }
  }

  return {
    filas,
    cargando,
    error,
    recargar,
    modoConsolidado,
    aviso,
    modalAbierto,
    editando,
    categoria,
    setCategoria,
    ejemploReal,
    setEjemploReal,
    guardando,
    avisoModal,
    abrirCrear,
    abrirEditar,
    cerrarModal,
    guardar,
    eliminar,
  }
}

export type SeguimientoHitssState = ReturnType<typeof useSeguimientoHitss>
