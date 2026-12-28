// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import axios from 'axios'
import { useMemo, useState } from 'react'
import { analitica } from '../../analitica'
import client from '../../api/client'
import { mensajeError } from '../../api/hooks'
import type { Aplicacion, Persona } from '../../types'
import { hoyISO } from './formatoFecha'
import type { PersonaExistente, RespuestaAltaPersona } from './tipos'

interface Args {
  /** `null` = alta nueva. */
  persona: Persona | null
  todas: Persona[]
  aplicaciones: Aplicacion[]
  roles: string[]
  tiposContratacion: string[]
  esGerente: boolean
  puedeVerContratacion: boolean
  puedeGuardar: boolean
  modoConsolidado: boolean
  aplicacionActiva: string
  onGuardado: () => void
}

/**
 * Estado y envío del formulario del panel. El componente que lo usa debe remontarse
 * (`key`) al cambiar de persona: el estado inicial sale de `persona`.
 */
export function useFormularioPersona({
  persona,
  todas,
  aplicaciones,
  roles,
  tiposContratacion,
  esGerente,
  puedeVerContratacion,
  puedeGuardar,
  modoConsolidado,
  aplicacionActiva,
  onGuardado,
}: Args) {
  const [nombre, setNombre] = useState(persona?.nombre ?? '')
  const [email, setEmail] = useState(persona?.email ?? '')
  const [emailAlternativo, setEmailAlternativo] = useState(persona?.email_alternativo ?? '')
  const [cedula, setCedula] = useState(persona?.cedula ?? '')
  const [codigoEmpleado, setCodigoEmpleado] = useState(persona?.codigo_empleado ?? '')
  const [rol, setRol] = useState(persona?.rol_operativo ?? roles[0] ?? '')
  const [tipo, setTipo] = useState(persona?.tipo_contratacion ?? '')
  const [squads, setSquads] = useState<string[]>(persona?.squads ?? [])
  const [activo, setActivo] = useState(persona?.activo ?? true)
  // Fecha de efecto de la desactivación: por defecto hoy, o la ya registrada si está inactiva.
  const [fechaEfecto, setFechaEfecto] = useState(
    persona && !persona.activo
      ? (persona.fecha_efecto_desactivacion ?? persona.fecha_desactivacion ?? '').slice(0, 10)
      : hoyISO(),
  )
  const [valorPersona, setValorPersona] = useState(String(persona?.valor_persona ?? 0))
  const [valorPerifericos, setValorPerifericos] = useState(String(persona?.valor_perifericos ?? 0))
  const [aplicacionManual, setAplicacionManual] = useState('')
  const [errorCorreo, setErrorCorreo] = useState('')
  const [errorGeneral, setErrorGeneral] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [personaExistente, setPersonaExistente] = useState<PersonaExistente | null>(null)

  const codigoPorSquad = useMemo(() => {
    const m = new Map<string, string>()
    for (const a of aplicaciones) m.set(a.nombre, a.codigo)
    return m
  }, [aplicaciones])

  const aplicacionEfectiva = useMemo(() => {
    if (aplicacionManual) return aplicacionManual
    for (const s of squads) {
      const cod = codigoPorSquad.get(s)
      if (cod) return cod
    }
    return modoConsolidado ? '' : aplicacionActiva
  }, [aplicacionManual, squads, codigoPorSquad, modoConsolidado, aplicacionActiva])

  const nombreAplicacion = (codigo: string) => aplicaciones.find((a) => a.codigo === codigo)?.nombre ?? codigo

  // Registro de la desactivación (solo lectura): el día en que se hizo, distinto del efecto.
  const fechaRegistro = persona && !persona.activo ? persona.fecha_desactivacion ?? null : null

  const opcionesRol = useMemo(() => (rol && !roles.includes(rol) ? [...roles, rol] : roles), [roles, rol])
  const opcionesTipo = useMemo(
    () => (tipo && !tiposContratacion.includes(tipo) ? [...tiposContratacion, tipo] : tiposContratacion),
    [tiposContratacion, tipo],
  )

  async function guardar(): Promise<void> {
    if (!puedeGuardar || guardando) return
    setErrorCorreo('')
    setErrorGeneral('')
    if (!nombre.trim()) {
      setErrorGeneral('El nombre es obligatorio.')
      return
    }

    // Correo único: en edición avisa si pertenece a otra persona. En el alta no bloquea
    // (el backend añade el squad a la persona existente y lo notifica).
    const correo = email.trim().toLowerCase()
    if (correo && persona) {
      const otra = todas.find((p) => p.id !== persona.id && (p.email ?? '').trim().toLowerCase() === correo)
      if (otra) {
        setErrorCorreo(`El correo "${email}" ya pertenece a otra persona (${otra.nombre}).`)
        return
      }
    }

    const payload: Record<string, unknown> = {
      nombre: nombre.trim(),
      email: email.trim() || null,
      email_alternativo: emailAlternativo.trim() || null,
      cedula: cedula.trim() || null,
      codigo_empleado: codigoEmpleado.trim() || null,
      rol_operativo: rol,
      activo,
    }
    // Sin permiso de contratación el campo no viaja: el PUT es parcial y el backend conserva el valor.
    if (puedeVerContratacion) payload.tipo_contratacion = tipo || null
    // `squads` es derivado de las membresías: solo viaja en el alta (arranca las membresías).
    if (!persona) payload.squads = squads
    if (esGerente) {
      payload.valor_persona = Number(valorPersona) || 0
      payload.valor_perifericos = Number(valorPerifericos) || 0
    }
    if (!activo && fechaEfecto) payload.fecha_efecto_desactivacion = fechaEfecto

    const confirmarFormulario = analitica.prepararEnvioFormulario('persona')
    setGuardando(true)
    try {
      if (persona) {
        // Campos sin UI de edición: se reenvían tal cual para no perderlos.
        await client.put(`/personas/${persona.id}`, {
          ...payload,
          es_lider_tecnico: persona.es_lider_tecnico ?? false,
          permite_sobrecarga: persona.permite_sobrecarga ?? false,
          usuario_id: persona.usuario_id ?? null,
        })
        confirmarFormulario()
        onGuardado()
      } else {
        if (!aplicacionEfectiva) {
          setErrorGeneral('Selecciona al menos un squad o una aplicación.')
          return
        }
        const { data } = await client.post<RespuestaAltaPersona>('/personas', {
          ...payload,
          aplicacion_id: aplicacionEfectiva,
        })
        confirmarFormulario()
        if (data?.existente === true) {
          // No se creó: se muestra el popup y el panel se cierra al aceptar.
          setPersonaExistente({
            nombre: data.nombre,
            email: data.email ?? email.trim(),
            squadsAgregados: data.squads_agregados ?? [],
            squadsYaTenia: data.squads_ya_tenia ?? [],
          })
        } else {
          onGuardado()
        }
      }
    } catch (err) {
      const detalle = mensajeError(err)
      const sinAcceso = axios.isAxiosError(err) && err.response?.status === 403
      setErrorGeneral(
        sinAcceso && !persona
          ? `${detalle}. La persona se crea en la aplicación de su primer squad` +
            `${aplicacionEfectiva ? ` («${nombreAplicacion(aplicacionEfectiva)}»)` : ''}, y no tienes acceso de escritura a ella. ` +
            'Elige como primer squad uno de la aplicación activa y vuelve a intentarlo.'
          : detalle,
      )
    } finally {
      setGuardando(false)
    }
  }

  return {
    nombre, setNombre,
    email, setEmail,
    emailAlternativo, setEmailAlternativo,
    cedula, setCedula,
    codigoEmpleado, setCodigoEmpleado,
    rol, setRol,
    tipo, setTipo,
    squads, setSquads,
    activo, setActivo,
    fechaEfecto, setFechaEfecto,
    fechaRegistro,
    valorPersona, setValorPersona,
    valorPerifericos, setValorPerifericos,
    aplicacionManual, setAplicacionManual,
    aplicacionEfectiva,
    nombreAplicacion,
    opcionesRol,
    opcionesTipo,
    errorCorreo,
    errorGeneral,
    guardando,
    personaExistente,
    guardar,
  }
}
