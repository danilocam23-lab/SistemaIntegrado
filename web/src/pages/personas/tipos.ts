// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import type { Persona } from '../../types'

export interface PersonaResumen {
  id: string
  nombre: string
  email: string | null
  codigo_empleado?: string | null
  squads: string[]
  activo: boolean
  aplicacion_id: string
  score: number
}

export interface GrupoDuplicados {
  nombre: string
  rol: string
  total: number
  ganador: PersonaResumen
  duplicados: PersonaResumen[]
  /** Criterio de agrupación (opcional por compatibilidad con el backend anterior). */
  motivo?: 'nombre' | 'correo' | 'nombre y correo'
  /** Correo compartido por el grupo, si aplica. */
  email?: string | null
}

export type EstadoFiltro = 'todas' | 'activas' | 'inactivas'
export type VistaPersonas = 'lista' | 'por-rol'

export interface FiltrosPersonas {
  busqueda: string
  rol: string
  estado: EstadoFiltro
  squad: string
  contratacion: string
}

export const FILTROS_INICIALES: FiltrosPersonas = {
  busqueda: '',
  rol: '',
  estado: 'todas',
  squad: '',
  contratacion: '',
}

/** Respuesta de `POST /personas`: 201 con `existente: false`, o 200 si el correo ya existía. */
export interface RespuestaAltaPersona extends Persona {
  existente?: boolean
  squads_agregados?: string[]
  squads_ya_tenia?: string[]
}

/** Datos del popup "La persona ya existe". */
export interface PersonaExistente {
  nombre: string
  email: string
  squadsAgregados: string[]
  squadsYaTenia: string[]
}

/** Respuesta de `GET /personas/{id}/impacto`. */
export interface ImpactoEliminacion {
  persona_id: string
  nombre: string
  cascada: { asignaciones: number; capacidades: number }
  referencias: { requerimientos: number; squads: number }
  eliminable: boolean
}
