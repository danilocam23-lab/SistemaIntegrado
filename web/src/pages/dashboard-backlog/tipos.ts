// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/** Nivel de avance (mismo criterio de umbrales que la insignia de ANS). */
export type NivelAvance = 'exito' | 'alerta' | 'error'

export interface FilaSquad {
  squadId: string | null
  squad: string
  reqs: number
  /** Horas estimadas de los requerimientos (total_horas_estimadas completas). */
  horas: number
  /** Horas de las entregas que caen en el periodo seleccionado. */
  horasEntregas: number
  entregas: number
  ansActaCumple: number
  ansActaTotal: number
  ansEntregaCumple: number
  ansEntregaTotal: number
  aplicacionesEpmCount: number
}

export interface RegistroSoporteResumen {
  id: string
  Work_Order_ID: string
  /** Nombre del squad al que pertenece la WO (puede faltar). */
  squad?: string | null
  End_Assignment_Task_30: string
  Horas_Estimadas: string
  Horas_Aprobadas: string
  /** Minutos sueltos aprobados; se suman a las horas (minutos / 60). */
  Minutos_Aprobados?: string
  Horas_Reales: string
}

export interface ResumenSoporteResponse {
  registros: RegistroSoporteResumen[]
}

export interface FilaCapacidadSquad {
  squadId: string
  squad: string
  horas: number
  personas: number
}

export interface FilaDetallePersona {
  personaId: string
  nombre: string
  squad: string
  horas: number
  /** Notas del/los registro(s) de capacidad que suman estas horas (vacío = sin notas). */
  notas: string[]
}

export interface FilaEntregasMes {
  mes: string
  label: string
  entregas: number
  horas: number
}

export interface FilaTipoCosto {
  tipo: string
  /** Etiqueta del eje: tipo y % de requerimientos del periodo. */
  label: string
  reqs: number
  /** Horas estimadas (total_horas_estimadas), igual que la tabla de detalle. */
  horas: number
  porcentaje: number
}

export interface FilaWoMes {
  mes: string
  label: string
  wo: number
  woHoras: number
}

export interface FilaDetalleWo {
  mes: string
  label: string
  workOrder: string
  horasAprobadas: number
}

/** Resumen de la suma de WO por squad en los periodos seleccionados. */
export interface ResumenWoPorSquad {
  porSquad: Map<string, { horas: number; cantidad: number }>
  /** WO (por mes) de los periodos cuyo squad no se pudo resolver: no aparecen en las filas. */
  sinSquad: { cantidad: number; horas: number }
  /** WO sumadas de cada squad (mes, WO, horas), ordenadas por mes y WO. */
  detallePorSquad: Map<string, FilaDetalleWo[]>
}

export interface FilaDetalleAplicacionEpm {
  aplicacionEpm: string
  cantidadRequerimientos: number
}

export interface FilaDetalleEntrega {
  reqId: string
  codigoReq: string
  nombreActa: string
  entregaNum: number
  fechaComprometida: string | null
  estado: string
  horas: number
}

/** Fila de squad enriquecida con porcentajes de ANS, carga y estado de riesgo. */
export interface FilaSquadAnalisis extends FilaSquad {
  porcentajeActa: number | null
  porcentajeEntrega: number | null
  nivelActa: NivelAvance | null
  nivelEntrega: NivelAvance | null
  /** Peor nivel entre ANS Acta y ANS Entrega (null si ninguno tiene datos). */
  nivelGlobal: NivelAvance | null
  /** Horas disponibles del squad en el periodo (null si no hay capacidad configurada). */
  capacidadHoras: number | null
  /** Personas distintas que aportan capacidad al squad en los periodos seleccionados. */
  personasCapacidad: number
  /** Horas aprobadas de las WO del squad en el periodo. */
  horasWo: number
  /** Cantidad de WO distintas (por mes) que suman a `horasWo`. */
  cantidadWo: number
  /** Carga del periodo = horas de entregas + horas aprobadas WO. */
  horasCarga: number
  /** Carga del periodo / capacidad del periodo, en % (null si no hay capacidad). */
  utilizacion: number | null
  sobrecarga: boolean
}

export interface ResumenRiesgo {
  criticos: number
  enAtencion: number
  sobrecargados: number
  /** Squads con al menos un indicador fuera de "exito" o en sobrecarga. */
  enRiesgo: number
}

/** Presets rápidos del filtro de rango: últimos N meses o todo el histórico. */
export type PresetRango = 3 | 6 | 12 | 'todo'
