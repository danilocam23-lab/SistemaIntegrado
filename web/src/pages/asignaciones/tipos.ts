// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import type { Asignacion, BacklogFuturo, Persona } from '../../types'
import { anoActualColombia, mesActualColombia } from './anosAsignaciones'

export const ESTADO_ACTIVO = 'ESTIMACION APROBADA ENTREGA PENDIENTE'

// Roles válidos para asignaciones (excluye LT_EPM)
// Si se crean nuevos roles, se incluirán automáticamente
export const ROLES_EXCLUIDOS = ['LT_EPM']

export type AsignacionItem = Asignacion & {
  aplicacion_id?: string
  activo?: boolean
}

export interface OpcionReq {
  id: string
  label: string
  aplicacionId: string
  estado?: string
}

/** Horas de Azure DevOps ya agregadas para una persona (o para "sin persona"). */
export interface HorasAzureGrupo {
  originalEstimate: number
  completedWork: number
  remainingWork: number
  /** Meses ('YYYY-MM') con horas trabajadas de la persona en la Feature (solo filas por persona). */
  meses?: string[]
}

export interface ItemGrupo {
  asig: AsignacionItem
  horasCarga: number
  /** `null` cuando el requerimiento del grupo no tiene Feature de Azure vinculada. */
  horasAzure: HorasAzureGrupo | null
  /** `true` cuando la fila es sintética: persona con horas reales de Azure bajo
   *  la Feature del requerimiento pero sin Asignación creada. Fila de solo lectura. */
  sinAsignacionFormal?: boolean
}

export interface GrupoReq {
  reqId: string | null
  reqLabel: string
  reqEstado: string | null
  /** Horas estimadas del requerimiento (calculado en `gruposReq`, donde ya se
   *  hace el `find`, para que la cabecera de la vista no lo repita). */
  horasEstimadas: number | null
  /** `id_azure_hitss` del requerimiento del grupo (`null` = sin Feature vinculada). */
  idAzureHitss: number | null
  /** Horas de Tasks de Azure sin persona reconocida en el sistema (incluye
   *  `email: null` y correos que no coinciden con ningún `Persona.email`).
   *  `null` si el grupo no tiene Feature vinculada. */
  horasAzureSinPersona: HorasAzureGrupo | null
  /** Suma de todas las horas de Azure de la Feature (con o sin persona).
   *  `null` si el grupo no tiene Feature vinculada. */
  horasAzureTotal: HorasAzureGrupo | null
  items: ItemGrupo[]
}

export interface RequerimientoDePersona {
  reqId: string | null
  reqLabel: string
  reqEstado: string | null
  asig: AsignacionItem
  horasCarga: number
}

export interface GrupoPersona {
  persona: Persona
  reqs: RequerimientoDePersona[]
}

/** Filtro "Mostrar" de la barra: todo, solo con alerta (sobrecarga) o solo prioridad. */
export type FiltroMostrar = 'todo' | 'alerta' | 'prioridad'

export type OrdenPersonas = 'carga' | 'nombre'

export type VistaAsignaciones = 'actas' | 'personas'

export interface FiltrosAsignaciones {
  vista: VistaAsignaciones
  /** Año de solicitud del acta; [] incluye todos, también los registros sin fecha. */
  anos: string[]
  estado: string
  persona: string
  /** Búsqueda de texto por requerimiento (SC, REQ, nombre). */
  requerimiento: string
  mostrar: FiltroMostrar
  orden: OrdenPersonas
  /** Mes de carga ('YYYY-MM') que consulta `GET /asignaciones/carga`; distinto del año de solicitud del acta. */
  mes: string
}

export const FILTROS_INICIALES: FiltrosAsignaciones = {
  vista: 'actas',
  anos: [anoActualColombia()],
  estado: ESTADO_ACTIVO,
  persona: '__todos__',
  requerimiento: '',
  mostrar: 'todo',
  orden: 'carga',
  mes: mesActualColombia(),
}

export interface WoPersona {
  id: string
  wo_id: string
  assigned_to: string
  status: string
  priority: string
  created_date: string
  descripcion: string
}

export type BacklogPorPersonaMap = Map<string, BacklogFuturo[]>

/** Respuesta de `GET /azdo/esquema/detalle-feature`: desglose de horas por Sprint y por Mes. */
export interface EntradaDetalleAzure {
  email: string | null
  horas: number
}

export interface GrupoDetalleAzure {
  clave: string
  total_horas: number
  personas: EntradaDetalleAzure[]
}

export interface RespuestaDetalleAzure {
  por_sprint: GrupoDetalleAzure[]
  por_mes: GrupoDetalleAzure[]
}

// ─── Respuesta de `GET /asignaciones/carga?mes=YYYY-MM` (carga del equipo en el mes) ───

export type NivelCargaEquipo = 'sobrecarga' | 'alta' | 'normal' | 'holgura'

/** Detalle de una asignación en el mes: horas y promedio diario según su vigencia. */
export interface AsignacionCargaEquipo {
  id: string
  requerimiento_id: string | null
  total_porcentaje: number
  /** 'YYYY-MM-DD'; `null` = desde siempre. */
  fecha_inicio: string | null
  /** 'otros' = requerimiento no activo: informativa, no cuenta en la carga. */
  tipo: 'activa' | 'sin_req' | 'otros'
  vigente: boolean
  dias_vigentes: number
  horas_mes: number
  promedio_dia: number
}

/** WO de soporte de una persona con su aporte (o no) a la carga del mes. */
export interface WoCargaEquipo {
  id: string
  wo_id: string
  status: string
  horas_aprobadas: number
  horas_estimadas: number
  horas_reales: number
  fecha_programada_inicio: string | null
  fecha_programada_fin: string | null
  vencida: boolean
  dias_vencida: number
  /** `true` si suma a la carga (tiene horas aprobadas). */
  cuenta: boolean
  horas_mes: number
}

export interface PersonaCargaEquipo {
  persona_id: string
  nombre: string
  capacidad_horas: number
  /** Capacidad del mes uniforme para todos (días hábiles del calendario × 8). */
  capacidad_base_mes?: number
  /** Capacidad del mes prorrateada por horas hábiles transcurridas hasta hoy (la calcula el backend). */
  capacidad_horas_a_hoy?: number
  /** yyyy-mm-dd: fecha en que la persona dejó el equipo, solo si cae dentro del mes (entonces la capacidad a hoy se corta ahí). */
  desvinculada_el?: string | null
  capacidad_por_defecto: boolean
  horas_req: number
  horas_sin_req: number
  horas_wo: number
  horas_otros: number
  horas_total: number
  pct_req: number
  pct_sin_req: number
  pct_wo: number
  pct_total: number
  nivel: NivelCargaEquipo
  asignaciones: AsignacionCargaEquipo[]
  wo: WoCargaEquipo[]
  wo_vencidas: number
}

export interface RespuestaCargaEquipo {
  mes: string
  dias_habiles_mes: number
  base_mes: number
  wo_sin_persona: number
  personas: PersonaCargaEquipo[]
}
