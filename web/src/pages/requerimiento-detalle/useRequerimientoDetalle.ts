// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import client from '../../api/client'
import { analitica } from '../../analitica'
import { mensajeError } from '../../api/hooks'
import { ESTADO_HORAS_SIGUIENTE_ANIO_EDITABLE } from '../../constantes'
import type { Entrega, EventoBitacora, Liquidacion, Requerimiento } from '../../types'
import { convertirHorasSiguienteAnio, convertirMesNoTrabajo } from './horasSiguienteAnio'
import { CATEGORIA_OTRA, mensajeValidacionSeguimientoHitss } from './validacionSeguimientoHitss'

/**
 * Los campos editables del detalle del requerimiento.
 *
 * INVARIANTE: `seguimiento` y `tipificacion` son el MISMO estado que consumen
 * la tarjeta "Datos generales" (a través de `guardar`, PUT `/requerimientos/:id`)
 * y la tarjeta "Seguimiento Hitss" (a través de `guardarTipificacionReq`, PATCH
 * `/requerimientos/detalle-ans`). No deben separarse: "Guardar cambios" arrastra
 * lo tecleado en la tarjeta Hitss aunque no se haya guardado aparte.
 */
export interface ValoresRequerimiento {
  nombreActa: string
  codigoSc: string
  tipoCosto: string
  squadId: string
  ltHitssId: string
  ltEpmId: string
  scrumId: string
  analistaId: string
  horasIniciales: string
  horas: string
  horasSiguienteAnio: string
  fechaEntregaComprometidaSiguienteAnio: string
  fechaRealEntregaSiguienteAnio: string
  mesNoTrabajoSiguienteAnio: string
  fechaSolicitudActa: string
  fechaRealEntregaEst: string
  seguimiento: string
  tipificacion: string
  /** Categorías de Seguimiento Hitss (catálogo + "Otra"). */
  categoriasSeguimiento: string[]
  /** Texto de "¿Cuál?"; solo aplica si `categoriasSeguimiento` incluye "Otra". */
  categoriaOtra: string
  actaTrabajo: string
  idAzureHitss: string
}

const VALORES_VACIOS: ValoresRequerimiento = {
  nombreActa: '',
  codigoSc: '',
  tipoCosto: 'TYM',
  squadId: '',
  ltHitssId: '',
  ltEpmId: '',
  scrumId: '',
  analistaId: '',
  horasIniciales: '',
  horas: '',
  horasSiguienteAnio: '',
  fechaEntregaComprometidaSiguienteAnio: '',
  fechaRealEntregaSiguienteAnio: '',
  mesNoTrabajoSiguienteAnio: '',
  fechaSolicitudActa: '',
  fechaRealEntregaEst: '',
  seguimiento: '',
  tipificacion: '',
  categoriasSeguimiento: [],
  categoriaOtra: '',
  actaTrabajo: '',
  idAzureHitss: '',
}

export interface CamposRequerimiento {
  valores: ValoresRequerimiento
  actualizar: <K extends keyof ValoresRequerimiento>(clave: K, valor: ValoresRequerimiento[K]) => void
}

interface Opciones {
  modoConsolidado: boolean
  puedeEditarReq: boolean
  puedeEditarTipificacion: boolean
  puedeVerHorasSiguienteAnio?: boolean
  puedeEditarHorasSiguienteAnio?: boolean
}

/**
 * Estado y escrituras del detalle del requerimiento: carga (`req`,
 * `liquidacion`, `eventos`), formulario de datos generales, las 8 escrituras
 * async y la edición en línea de tipificación por entrega.
 */
export function useRequerimientoDetalle(
  reqId: string | undefined,
  {
    modoConsolidado, puedeEditarReq, puedeEditarTipificacion,
    puedeVerHorasSiguienteAnio = false, puedeEditarHorasSiguienteAnio = false,
  }: Opciones,
) {
  const [req, setReq] = useState<Requerimiento | null>(null)
  const [liquidacion, setLiquidacion] = useState<Liquidacion | null>(null)
  const [eventos, setEventos] = useState<EventoBitacora[]>([])
  const [aviso, setAviso] = useState('')
  const [ok, setOk] = useState('')
  const [hayConflicto, setHayConflicto] = useState(false)
  const [guardandoHorasSiguienteAnio, setGuardandoHorasSiguienteAnio] = useState(false)
  const [errorHorasSiguienteAnio, setErrorHorasSiguienteAnio] = useState('')
  const [okHorasSiguienteAnio, setOkHorasSiguienteAnio] = useState('')
  const [guardandoSeguimientoEpm, setGuardandoSeguimientoEpm] = useState(false)
  const [errorSeguimientoEpm, setErrorSeguimientoEpm] = useState('')
  const [okSeguimientoEpm, setOkSeguimientoEpm] = useState('')

  // Estado único de "Datos generales", "Seguimiento Hitss" y
  // "Horas para el siguiente año"; el bloque de horas tiene guardado propio.
  const [valores, setValores] = useState<ValoresRequerimiento>(VALORES_VACIOS)

  const actualizar = useCallback(
    <K extends keyof ValoresRequerimiento>(clave: K, valor: ValoresRequerimiento[K]): void => {
      setValores((v) => ({ ...v, [clave]: valor }))
    },
    [],
  )

  // Edición inline de Observaciones Hitss / Tipificación por entrega
  // (visible para quienes tengan requerimientos.tipificacion.editar aunque no
  // tengan requerimientos.editar completo).
  const [tipifEdicion, setTipifEdicion] = useState<Record<number, { obs: string; tip: string }>>({})
  const [guardandoTipif, setGuardandoTipif] = useState<Set<number>>(new Set())

  const recargar = useCallback(async () => {
    if (!reqId) return
    try {
      const { data } = await client.get<Requerimiento>(`/requerimientos/${reqId}`)
      setReq(data)
      setValores({
        nombreActa: data.nombre ?? '',
        codigoSc: data.solicitud?.codigo_sc ?? '',
        tipoCosto: data.solicitud?.tipo_costo ?? 'TYM',
        squadId: data.solicitud?.squad_id ?? '',
        ltHitssId: data.solicitud?.lt_hitss_id ?? '',
        ltEpmId: data.solicitud?.lt_epm_id ?? '',
        scrumId: data.solicitud?.scrum_id ?? '',
        analistaId: data.solicitud?.analista_requerimientos_id ?? '',
        horasIniciales: data.horas_estimadas_inicialmente != null ? String(data.horas_estimadas_inicialmente) : '',
        horas: data.total_horas_estimadas != null ? String(data.total_horas_estimadas) : '',
        horasSiguienteAnio: '',
        fechaEntregaComprometidaSiguienteAnio: '',
        fechaRealEntregaSiguienteAnio: '',
        mesNoTrabajoSiguienteAnio: '',
        fechaSolicitudActa: data.fecha_solicitud_acta ? data.fecha_solicitud_acta.slice(0, 16) : '',
        fechaRealEntregaEst: data.fecha_real_entrega_estimacion
          ? data.fecha_real_entrega_estimacion.slice(0, 16)
          : '',
        seguimiento: data.seguimiento ?? '',
        tipificacion: data.tipificacion ?? '',
        categoriasSeguimiento: data.categorias_seguimiento ?? [],
        categoriaOtra: data.categoria_otra ?? '',
        actaTrabajo: data.acta_trabajo ?? '',
        idAzureHitss: data.id_azure_hitss != null ? String(data.id_azure_hitss) : '',
      })
      const [liq, bit] = await Promise.all([
        client.get<Liquidacion>(`/requerimientos/${reqId}/liquidacion`),
        client.get<EventoBitacora[]>(`/bitacora?entidad_id=${data.id}`),
      ])
      setLiquidacion(liq.data)
      setEventos(bit.data)
    } catch (err) {
      setAviso(mensajeError(err))
    }
  }, [reqId])

  useEffect(() => {
    recargar()
  }, [recargar])

  // En modo consolidado el cliente envía __todas__; las escrituras necesitan
  // el código real de la aplicación. Se obtiene del propio requerimiento
  // (aplicacion_id o squad_id de la solicitud como fallback).
  function writeConfig() {
    if (!modoConsolidado) return {}
    const appCode = req?.aplicacion_id || req?.solicitud?.squad_id
    return appCode ? { headers: { 'X-Aplicacion': appCode } } : {}
  }

  // PATCH /requerimientos/detalle-ans exige un contexto de escritura concreto:
  // en modo consolidado sin código de aplicación el backend responde 409.
  // Se avisa antes de enviar en vez de fallar mudo.
  function configDetalleAns(): ReturnType<typeof writeConfig> | null {
    const config = writeConfig()
    if (modoConsolidado && !('headers' in config)) {
      setAviso('No se pudo determinar la aplicación del requerimiento. Selecciona un squad concreto en el selector superior para guardar.')
      return null
    }
    return config
  }

  /** Cuerpo del POST: un registro nuevo (las horas son obligatorias). */
  function cuerpoNuevaEntregaSiguienteAnio() {
    const horas = convertirHorasSiguienteAnio(valores.horasSiguienteAnio)
    if (horas == null) throw new Error('Indica el número de horas para el siguiente año.')
    return {
      horas,
      fecha_entrega_comprometida: valores.fechaEntregaComprometidaSiguienteAnio || null,
      fecha_real_entrega: valores.fechaRealEntregaSiguienteAnio || null,
      mes_no_trabajo: convertirMesNoTrabajo(valores.mesNoTrabajoSiguienteAnio),
    }
  }

  /** Aplica la respuesta sin pisar otros borradores: solo lista y marca de concurrencia. */
  function aplicarEntregasSiguienteAnio(respuesta: Requerimiento | undefined): void {
    if (!respuesta) return
    setReq((actual) => actual
      ? {
        ...actual,
        entregas_siguiente_anio: respuesta.entregas_siguiente_anio ?? actual.entregas_siguiente_anio,
        ...(respuesta.actualizado_en ? { actualizado_en: respuesta.actualizado_en } : {}),
      }
      : actual)
  }

  async function refrescarBitacoraSiguienteAnio(entidadId: string): Promise<void> {
    try {
      const { data } = await client.get<EventoBitacora[]>(`/bitacora?entidad_id=${entidadId}`)
      setEventos(data)
    } catch (err) {
      setErrorHorasSiguienteAnio(`Los datos se guardaron, pero no se pudo actualizar la bitácora: ${mensajeError(err)}`)
    }
  }

  /** Valida permisos y contexto de escritura; devuelve la config o null (con error visible). */
  function prepararEscrituraSiguienteAnio(): ReturnType<typeof writeConfig> | null {
    setErrorHorasSiguienteAnio('')
    setOkHorasSiguienteAnio('')
    if (!puedeVerHorasSiguienteAnio || !puedeEditarHorasSiguienteAnio) {
      setErrorHorasSiguienteAnio('No tienes permiso para ver y editar las horas para el siguiente año.')
      return null
    }
    if (!req) return null
    if (req.estado !== ESTADO_HORAS_SIGUIENTE_ANIO_EDITABLE) {
      setErrorHorasSiguienteAnio(`Solo se pueden agregar o editar horas cuando el requerimiento está en ${ESTADO_HORAS_SIGUIENTE_ANIO_EDITABLE}.`)
      return null
    }
    const config = writeConfig()
    if (modoConsolidado && !('headers' in config)) {
      setErrorHorasSiguienteAnio('No se pudo determinar la aplicación del requerimiento. Selecciona un squad concreto en el selector superior para guardar.')
      return null
    }
    return config
  }

  async function guardarHorasSiguienteAnio(e: FormEvent): Promise<void> {
    e.preventDefault()
    if (guardandoHorasSiguienteAnio) return
    const config = prepararEscrituraSiguienteAnio()
    if (!config || !req) return
    setGuardandoHorasSiguienteAnio(true)
    try {
      const cuerpo = cuerpoNuevaEntregaSiguienteAnio()
      const respuesta = await client.post<Requerimiento>(`/requerimientos/${reqId}/horas-siguiente-anio`, cuerpo, config)
      aplicarEntregasSiguienteAnio(respuesta?.data)
      // Limpia solo los campos de este formulario; el resto de borradores se conserva.
      setValores((v) => ({
        ...v,
        horasSiguienteAnio: '',
        fechaEntregaComprometidaSiguienteAnio: '',
        fechaRealEntregaSiguienteAnio: '',
        mesNoTrabajoSiguienteAnio: '',
      }))
      setOkHorasSiguienteAnio('Registro de horas para el siguiente año agregado.')
      await refrescarBitacoraSiguienteAnio(req.id)
    } catch (err) {
      setErrorHorasSiguienteAnio(mensajeError(err))
    } finally {
      setGuardandoHorasSiguienteAnio(false)
    }
  }

  async function eliminarHorasSiguienteAnio(entregaId: string): Promise<void> {
    if (guardandoHorasSiguienteAnio) return
    const config = prepararEscrituraSiguienteAnio()
    if (!config || !req) return
    setGuardandoHorasSiguienteAnio(true)
    try {
      const respuesta = await client.delete<Requerimiento>(
        `/requerimientos/${reqId}/horas-siguiente-anio/${entregaId}`, config,
      )
      aplicarEntregasSiguienteAnio(respuesta?.data)
      setOkHorasSiguienteAnio('Registro de horas para el siguiente año eliminado.')
      await refrescarBitacoraSiguienteAnio(req.id)
    } catch (err) {
      setErrorHorasSiguienteAnio(mensajeError(err))
    } finally {
      setGuardandoHorasSiguienteAnio(false)
    }
  }

  /** Edita un registro (PATCH parcial). Fechas vacías se envían null. Devuelve true si se guardó. */
  async function editarHorasSiguienteAnio(
    entregaId: string,
    edicion: { horas: string; fechaComprometida: string; fechaReal: string; mesNoTrabajo: string },
  ): Promise<boolean> {
    if (guardandoHorasSiguienteAnio) return false
    const config = prepararEscrituraSiguienteAnio()
    if (!config || !req) return false
    setGuardandoHorasSiguienteAnio(true)
    try {
      const horas = convertirHorasSiguienteAnio(edicion.horas)
      if (horas == null) throw new Error('Indica el número de horas para el siguiente año.')
      const cuerpo = {
        horas,
        fecha_entrega_comprometida: edicion.fechaComprometida || null,
        fecha_real_entrega: edicion.fechaReal || null,
        mes_no_trabajo: convertirMesNoTrabajo(edicion.mesNoTrabajo),
      }
      const respuesta = await client.patch<Requerimiento>(
        `/requerimientos/${reqId}/horas-siguiente-anio/${entregaId}`, cuerpo, config,
      )
      aplicarEntregasSiguienteAnio(respuesta?.data)
      setOkHorasSiguienteAnio('Registro de horas para el siguiente año actualizado.')
      await refrescarBitacoraSiguienteAnio(req.id)
      return true
    } catch (err) {
      setErrorHorasSiguienteAnio(mensajeError(err))
      return false
    } finally {
      setGuardandoHorasSiguienteAnio(false)
    }
  }

  /** Agrega un registro al historial de Seguimiento EPM. Devuelve true si se guardó. */
  async function agregarSeguimientoEpm(texto: string): Promise<boolean> {
    if (guardandoSeguimientoEpm) return false
    setErrorSeguimientoEpm('')
    setOkSeguimientoEpm('')
    const limpio = texto.trim()
    if (!limpio) return false
    if (!puedeEditarReq) {
      setErrorSeguimientoEpm('No tienes permiso para editar requerimientos.')
      return false
    }
    if (!req) return false
    const config = writeConfig()
    if (modoConsolidado && !('headers' in config)) {
      setErrorSeguimientoEpm('No se pudo determinar la aplicación del requerimiento. Selecciona un squad concreto en el selector superior para guardar.')
      return false
    }
    setGuardandoSeguimientoEpm(true)
    try {
      const { data } = await client.post<Requerimiento>(
        `/requerimientos/${reqId}/seguimientos-epm`, { texto: limpio }, config,
      )
      // Solo se toman el historial, el espejo y la marca de concurrencia: reemplazar
      // todo el req no tocaría los borradores, pero así se evita pisar estado ajeno.
      setReq((actual) => actual
        ? {
          ...actual,
          seguimientos_epm: data.seguimientos_epm ?? actual.seguimientos_epm,
          seguimiento_epm: data.seguimiento_epm ?? null,
          ...(data.actualizado_en ? { actualizado_en: data.actualizado_en } : {}),
        }
        : actual)
      setOkSeguimientoEpm('Registro de seguimiento EPM agregado.')
      return true
    } catch (err) {
      setErrorSeguimientoEpm(mensajeError(err))
      return false
    } finally {
      setGuardandoSeguimientoEpm(false)
    }
  }

  async function guardar(e: FormEvent): Promise<void> {
    e.preventDefault()
    const confirmarFormulario = analitica.prepararEnvioFormulario('requerimiento_general')
    setAviso('')
    setOk('')
    setHayConflicto(false)
    if (!puedeEditarReq) {
      setAviso('No tienes permiso para editar requerimientos.')
      return
    }
    if (!req) return
    const errorValidacion = mensajeValidacionSeguimientoHitss(
      valores.tipificacion, valores.categoriasSeguimiento, valores.categoriaOtra,
    )
    if (errorValidacion) {
      setAviso(errorValidacion)
      return
    }
    try {
      await client.put(`/requerimientos/${reqId}`, {
        actualizado_en: req.actualizado_en ?? null,
        nombre: valores.nombreActa || null,
        solicitud: {
          ...req.solicitud,
          codigo_sc: valores.codigoSc,
          tipo_costo: valores.tipoCosto || null,
          squad_id: valores.squadId || null,
          lt_hitss_id: valores.ltHitssId || null,
          lt_epm_id: valores.ltEpmId || null,
          scrum_id: valores.scrumId || null,
          analista_requerimientos_id: valores.analistaId || null,
        },
        horas_estimadas_inicialmente: valores.horasIniciales ? Number(valores.horasIniciales) : null,
        total_horas_estimadas: valores.horas ? Number(valores.horas) : null,
        fecha_solicitud_acta: valores.fechaSolicitudActa || null,
        fecha_real_entrega_estimacion: valores.fechaRealEntregaEst || null,
        seguimiento: valores.seguimiento || null,
        tipificacion: valores.tipificacion || null,
        categorias_seguimiento: valores.categoriasSeguimiento,
        categoria_otra: valores.categoriasSeguimiento.includes(CATEGORIA_OTRA)
          ? valores.categoriaOtra.trim() : null,
        acta_trabajo: valores.actaTrabajo || null,
        id_azure_hitss: valores.idAzureHitss ? Number(valores.idAzureHitss) : null,
      }, writeConfig())
      confirmarFormulario()
      setOk('Cambios guardados.')
      recargar()
    } catch (err) {
      setAviso(mensajeError(err))
      // Concurrencia: no se recarga solo, para no perder lo tecleado; el usuario decide.
      if ((err as { response?: { status?: number } })?.response?.status === 409) setHayConflicto(true)
    }
  }

  /** Descarta lo tecleado y vuelve a cargar el requerimiento tras un conflicto de edición. */
  async function recargarTrasConflicto(): Promise<void> {
    setHayConflicto(false)
    setAviso('')
    await recargar()
  }

  async function guardarTipificacionReq(): Promise<void> {
    setAviso('')
    setOk('')
    if (!puedeEditarTipificacion) {
      setAviso('No tienes permiso para editar Seguimiento Hitss / Tipificación.')
      return
    }
    if (!req) return
    const errorValidacion = mensajeValidacionSeguimientoHitss(
      valores.tipificacion, valores.categoriasSeguimiento, valores.categoriaOtra,
    )
    if (errorValidacion) {
      setAviso(errorValidacion)
      return
    }
    const config = configDetalleAns()
    if (!config) return
    try {
      await client.patch('/requerimientos/detalle-ans', {
        tipo: 'requerimiento',
        req_id: req.id,
        seguimiento: valores.seguimiento || null,
        tipificacion: valores.tipificacion || null,
        categorias_seguimiento: valores.categoriasSeguimiento,
        categoria_otra: valores.categoriasSeguimiento.includes(CATEGORIA_OTRA)
          ? valores.categoriaOtra.trim() : null,
      }, config)
      setOk('Cambios guardados.')
      recargar()
    } catch (err) {
      setAviso(mensajeError(err))
    }
  }

  async function transicion(nuevoEstado: string): Promise<void> {
    setAviso('')
    setOk('')
    if (!puedeEditarReq) {
      setAviso('No tienes permiso para actualizar el estado del requerimiento.')
      return
    }
    try {
      await client.post(`/requerimientos/${reqId}/transicion`, { nuevo_estado: nuevoEstado }, writeConfig())
      recargar()
    } catch (err) {
      setAviso(mensajeError(err))
      // Transición rechazada (p. ej. 409): se recarga para que el selector vuelva al estado real.
      void recargar()
    }
  }

  async function agregarEntrega(
    e: FormEvent,
    construirCuerpo: () => Record<string, unknown>,
    alGuardar: () => void,
  ): Promise<void> {
    e.preventDefault()
    const idFormulario = e.currentTarget.getAttribute('data-analytics-form')
    const confirmarFormulario = analitica.prepararEnvioFormulario(idFormulario === 'entrega_editar' ? 'entrega_editar' : 'entrega')
    setAviso('')
    setOk('')
    if (!puedeEditarReq) {
      setAviso('No tienes permiso para crear o actualizar entregas.')
      return
    }
    try {
      await client.post(`/requerimientos/${reqId}/entregas`, construirCuerpo(), writeConfig())
      confirmarFormulario()
      alGuardar()
      recargar()
    } catch (err) {
      setAviso(mensajeError(err))
    }
  }

  async function eliminarEntrega(numero: number): Promise<void> {
    setAviso('')
    setOk('')
    if (!puedeEditarReq) {
      setAviso('No tienes permiso para eliminar entregas.')
      return
    }
    try {
      await client.delete(`/requerimientos/${reqId}/entregas/${numero}`, writeConfig())
      recargar()
    } catch (err) {
      setAviso(mensajeError(err))
    }
  }

  async function eliminarEvento(eventoId: string): Promise<void> {
    if (!confirm('¿Eliminar este evento de bitácora?')) return
    try {
      await client.delete(`/bitacora/${eventoId}`, writeConfig())
      setEventos((prev) => prev.filter((e) => e.id !== eventoId))
    } catch (err) {
      setAviso(mensajeError(err))
    }
  }

  function iniciarEdicionTipif(en: Entrega): void {
    setTipifEdicion((p) => ({
      ...p,
      [en.numero]: { obs: en.observaciones_hitss ?? '', tip: en.tipificacion ?? '' },
    }))
  }

  function cambiarTipif(numero: number, campo: 'obs' | 'tip', valor: string): void {
    setTipifEdicion((p) => ({ ...p, [numero]: { ...p[numero], [campo]: valor } }))
  }

  function cancelarTipif(numero: number): void {
    setTipifEdicion((p) => { const n = { ...p }; delete n[numero]; return n })
  }

  async function guardarTipifEntrega(numero: number): Promise<void> {
    const edicion = tipifEdicion[numero]
    if (!edicion || !req) return
    setAviso('')
    const config = configDetalleAns()
    if (!config) return
    setGuardandoTipif((s) => new Set(s).add(numero))
    try {
      await client.patch('/requerimientos/detalle-ans', {
        tipo: 'entrega',
        req_id: req.id,
        entrega_numero: numero,
        observaciones_hitss: edicion.obs || null,
        tipificacion: edicion.tip || null,
      }, config)
      setTipifEdicion((p) => { const n = { ...p }; delete n[numero]; return n })
      recargar()
    } catch (err) {
      setAviso(mensajeError(err))
    } finally {
      setGuardandoTipif((s) => { const n = new Set(s); n.delete(numero); return n })
    }
  }

  return {
    req,
    liquidacion,
    eventos,
    aviso,
    ok,
    setAviso,
    campos: { valores, actualizar } as CamposRequerimiento,
    recargar,
    hayConflicto,
    recargarTrasConflicto,
    guardar,
    guardarHorasSiguienteAnio,
    eliminarHorasSiguienteAnio,
    editarHorasSiguienteAnio,
    guardandoHorasSiguienteAnio,
    errorHorasSiguienteAnio,
    okHorasSiguienteAnio,
    guardandoSeguimientoEpm,
    errorSeguimientoEpm,
    okSeguimientoEpm,
    agregarSeguimientoEpm,
    guardarTipificacionReq,
    transicion,
    agregarEntrega,
    eliminarEntrega,
    eliminarEvento,
    tipifEdicion,
    guardandoTipif,
    iniciarEdicionTipif,
    cambiarTipif,
    cancelarTipif,
    guardarTipifEntrega,
  }
}
