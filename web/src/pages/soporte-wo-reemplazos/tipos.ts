// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

export interface WOReemplazo {
  id: string
  work_order_id: string
  horas_aprobadas: number | string | null
  end_assignment_task_30: string | null
  observacion: string | null
  creado_en: string | null
  actualizado_en: string | null
}

export interface ResultadoBusquedaWO {
  work_order_id: string
  horas_aprobadas: number | string | null
  end_assignment_task_30: string | null
  squad: string | null
  assigned_to: string | null
  status_wo: string | null
  summary: string | null
  ya_registrada: boolean
}

export function fechaDMA(iso: string | null | undefined): string {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'
}

const formatoHoras = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function formatearHoras(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  return Number.isFinite(n) ? formatoHoras.format(n) : '—'
}
