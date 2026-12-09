// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/**
 * Lógica pura (sin React) de la carga de trabajo por persona: umbrales del
 * medidor, formato de porcentajes y reparto equitativo que suma exactamente 100.
 */

import type { AsignacionCargaEquipo, PersonaCargaEquipo, WoCargaEquipo } from './tipos'

/** Horas "reales" de un requerimiento = horas estimadas × este factor (valor vigente, no cambia). */
export const FACTOR_HORAS_REALES = 0.9

/** Horas base del mes cuando no hay `horas_mes_default` en la configuración (valor vigente). */
export const HORAS_MES_POR_DEFECTO = 180

export type NivelCarga = 'sobrecarga' | 'alta' | 'normal' | 'holgura'

/** >100 sobrecarga · 90–100 alta · 70–89 normal · <70 holgura. */
export function nivelCarga(pct: number): NivelCarga {
  if (pct > 100) return 'sobrecarga'
  if (pct >= 90) return 'alta'
  if (pct >= 70) return 'normal'
  return 'holgura'
}

export const ETIQUETA_NIVEL: Record<NivelCarga, string> = {
  sobrecarga: 'sobrecarga',
  alta: 'carga alta',
  normal: 'carga normal',
  holgura: 'holgura',
}

export const TONO_CHIP_NIVEL: Record<NivelCarga, 'error' | 'alerta' | 'exito' | 'marca'> = {
  sobrecarga: 'error',
  alta: 'alerta',
  normal: 'exito',
  holgura: 'marca',
}

/** Clases literales (el JIT de Tailwind no ve nombres compuestos). */
export const CLASE_BARRA_NIVEL: Record<NivelCarga, string> = {
  sobrecarga: 'bg-red-600',
  alta: 'bg-amber-500',
  normal: 'bg-emerald-600',
  holgura: 'bg-marca-500',
}

export const CLASE_BORDE_NIVEL: Record<NivelCarga, string> = {
  sobrecarga: 'border-l-red-600',
  alta: 'border-l-amber-500',
  normal: 'border-l-emerald-600',
  holgura: 'border-l-marca-400',
}

/** Carga de una persona desglosada por el tipo de requerimiento de cada asignación. */
export interface CargaPersona {
  personaId: string
  /** % en requerimientos activos (el que valida el tope del 100%). */
  activa: number
  /** % en asignaciones sin requerimiento (cuentan en la carga, no bloquean). */
  sinReq: number
  /** % en requerimientos que ya no están activos (informativo, no cuenta). */
  otros: number
  /** Carga que cuenta para el medidor: activa + sin requerimiento. */
  total: number
  /** Nº de asignaciones en requerimientos activos. */
  nActivas: number
  /** Nº total de asignaciones de la persona. */
  nAsignaciones: number
  /** Capacidad base del mes (horas). */
  capacidadHoras: number
  /** `true` si no hay capacidad registrada para la persona y se usa la base por defecto. */
  capacidadPorDefecto: boolean
  /** Horas de carga según `total` y la capacidad base. */
  horas: number
  /** `true` si las cifras vienen de `GET /asignaciones/carga` (incluye WO y vigencia por fecha). */
  servidor: boolean
  /** % de la capacidad ocupado por WO de soporte (0 si no hay dato del servidor). */
  pctWo: number
  /** Horas del mes por tipo (solo con dato del servidor). */
  horasReq: number
  horasSinReq: number
  horasWo: number
  /** Detalle por asignación (id → horas del mes, promedio diario, vigencia); solo con servidor. */
  detalleAsignaciones: Map<string, AsignacionCargaEquipo> | null
  /** WO de la persona según el servidor; `null` si no hay dato (se usa la lista local). */
  woServidor: WoCargaEquipo[] | null
  woVencidas: number
}

export const cargaVacia = (personaId: string, capacidadHoras: number, porDefecto: boolean): CargaPersona => ({
  personaId,
  activa: 0,
  sinReq: 0,
  otros: 0,
  total: 0,
  nActivas: 0,
  nAsignaciones: 0,
  capacidadHoras,
  capacidadPorDefecto: porDefecto,
  horas: 0,
  servidor: false,
  pctWo: 0,
  horasReq: 0,
  horasSinReq: 0,
  horasWo: 0,
  detalleAsignaciones: null,
  woServidor: null,
  woVencidas: 0,
})

/**
 * Sustituye las cifras locales por las del servidor (mes consultado). Conserva
 * de la carga local los contadores (`nActivas`, `nAsignaciones`) que usan el
 * reparto y los avisos. El nivel y la sobrecarga salen de `total` (= pct_total).
 */
export function fusionarCargaServidor(local: CargaPersona, srv: PersonaCargaEquipo): CargaPersona {
  return {
    ...local,
    activa: srv.pct_req,
    sinReq: srv.pct_sin_req,
    otros: srv.capacidad_horas > 0 ? (srv.horas_otros / srv.capacidad_horas) * 100 : local.otros,
    total: srv.pct_total,
    capacidadHoras: srv.capacidad_horas,
    capacidadPorDefecto: srv.capacidad_por_defecto,
    horas: srv.horas_total,
    servidor: true,
    pctWo: srv.pct_wo,
    horasReq: srv.horas_req,
    horasSinReq: srv.horas_sin_req,
    horasWo: srv.horas_wo,
    detalleAsignaciones: new Map(srv.asignaciones.map((a) => [a.id, a])),
    woServidor: srv.wo,
    woVencidas: srv.wo_vencidas,
  }
}

/** Texto de apoyo (title) con las horas de una carga: "12 h de 160 h (capacidad por defecto)". */
export function textoHorasCarga(carga: CargaPersona): string {
  return `${formatearHorasAprox(carga.horas)} h de ${formatearPct(carga.capacidadHoras)} h${carga.capacidadPorDefecto ? ' (capacidad por defecto)' : ''}`
}

/** Horas que aporta una asignación a su persona: dato del servidor (por id) o, sin él, el cálculo local. */
export function horasPromedioAsignacion(carga: CargaPersona, asigId: string, horasLocal: number): number {
  const detalle = carga.detalleAsignaciones?.get(asigId)
  if (!detalle) return horasLocal
  return detalle.tipo === 'otros' ? 0 : detalle.horas_mes
}

const MESES_ABREVIADOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** ['2026-01','2026-02'] → 'ene, feb 2026'; con varios años: 'nov, dic 2025 · ene 2026'. */
export function formatearMesesAbreviados(meses: string[]): string {
  const porAno = new Map<string, string[]>()
  for (const mes of [...meses].sort()) {
    const m = /^(\d{4})-(\d{2})$/.exec(mes)
    if (!m) continue
    const nombre = MESES_ABREVIADOS[Number(m[2]) - 1]
    if (!nombre) continue
    porAno.set(m[1], [...(porAno.get(m[1]) ?? []), nombre])
  }
  return Array.from(porAno, ([ano, nombres]) => `${nombres.join(', ')} ${ano}`).join(' · ')
}

/** Redondea a 1 decimal y quita el ".0" (40 → "40", 33.333 → "33.3"). */
export function formatearPct(valor: number): string {
  const redondeado = Math.round(valor * 10) / 10
  return Number.isInteger(redondeado) ? String(redondeado) : redondeado.toFixed(1)
}

/**
 * Reparto equitativo de 100 entre `n` asignaciones que suma EXACTAMENTE 100:
 * todos reciben el piso y el resto se reparte de a 1 punto empezando por las
 * primeras (6 → 17, 17, 17, 17, 16, 16).
 */
export function repartirIgual(n: number): number[] {
  if (n <= 0) return []
  const base = Math.floor(100 / n)
  const resto = 100 - base * n
  return Array.from({ length: n }, (_, i) => (i < resto ? base + 1 : base))
}

/** Aproxima unas horas al 0,5 h más cercano (solo presentación; no altera cálculos). */
export function aproximarHoras(horas: number): number {
  return Math.round(horas * 2) / 2
}

/** Horas aproximadas al 0,5 como texto sin ".0" sobrante (40 → "40", 12.3 → "12.5"). */
export function formatearHorasAprox(horas: number): string {
  const aprox = aproximarHoras(horas)
  return Number.isInteger(aprox) ? String(aprox) : aprox.toFixed(1)
}

/** Iniciales para el avatar ("Jose Danilo Camacho" → "JD"). */
export function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return '?'
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase()
  return (partes[0][0] + partes[1][0]).toUpperCase()
}
