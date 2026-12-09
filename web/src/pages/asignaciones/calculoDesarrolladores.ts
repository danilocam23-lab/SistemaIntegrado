// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/**
 * Lógica pura (sin React) del dashboard de desarrolladores: une las personas con
 * la carga del mes (`GET /asignaciones/carga`), aplica los filtros y calcula los
 * KPIs, las agrupaciones y los resúmenes de horas de Azure DevOps por requerimiento.
 */

import type { Persona, Requerimiento } from '../../types'
import { ETIQUETA_NIVEL, nivelCarga } from './carga'
import type { NivelCarga } from './carga'
import { ROLES_EXCLUIDOS } from './tipos'
import type { PersonaCargaEquipo } from './tipos'
import type { HorasAzureFeatureEntry } from './useHorasAzurePorFeature'

export const SIN_SQUAD = 'Sin squad'

export interface PersonaDashboard {
  id: string
  nombre: string
  rol: string
  /** Squads vigentes hoy; `[SIN_SQUAD]` si no tiene ninguno. */
  squads: string[]
  carga: PersonaCargaEquipo
  nivel: NivelCarga
}

/** Conjuntos vacíos = sin filtro. `niveles` guarda las etiquetas de `ETIQUETA_NIVEL`. */
export interface FiltrosDashboard {
  squads: Set<string>
  roles: Set<string>
  niveles: Set<string>
}

/** Personas activas con rol operativo (sin `ROLES_EXCLUIDOS`) que tienen carga en el mes. */
export function construirPersonas(
  personas: Persona[],
  cargaPorPersona: Map<string, PersonaCargaEquipo> | null,
): PersonaDashboard[] {
  if (!cargaPorPersona) return []
  const resultado: PersonaDashboard[] = []
  for (const persona of personas) {
    if (!persona.activo || !persona.rol_operativo || ROLES_EXCLUIDOS.includes(persona.rol_operativo)) continue
    const carga = cargaPorPersona.get(persona.id)
    if (!carga) continue
    const squads = (persona.squads ?? []).filter(Boolean)
    resultado.push({
      id: persona.id,
      nombre: persona.nombre,
      rol: persona.rol_operativo,
      squads: squads.length > 0 ? squads : [SIN_SQUAD],
      carga,
      nivel: nivelCarga(carga.pct_total),
    })
  }
  return resultado.sort((a, b) => b.carga.pct_total - a.carga.pct_total || a.nombre.localeCompare(b.nombre, 'es'))
}

export function filtrarPersonas(personas: PersonaDashboard[], filtros: FiltrosDashboard): PersonaDashboard[] {
  return personas.filter((p) =>
    (filtros.squads.size === 0 || p.squads.some((s) => filtros.squads.has(s))) &&
    (filtros.roles.size === 0 || filtros.roles.has(p.rol)) &&
    (filtros.niveles.size === 0 || filtros.niveles.has(ETIQUETA_NIVEL[p.nivel])),
  )
}

export function opcionesSquad(personas: PersonaDashboard[]): string[] {
  return Array.from(new Set(personas.flatMap((p) => p.squads))).sort((a, b) => a.localeCompare(b, 'es'))
}

export function opcionesRol(personas: PersonaDashboard[]): string[] {
  return Array.from(new Set(personas.map((p) => p.rol))).sort((a, b) => a.localeCompare(b, 'es'))
}

export interface ResumenDashboard {
  personas: number
  /** Promedio simple de `pct_total` de las personas filtradas. */
  cargaPromedio: number
  enSobrecarga: number
  horasComprometidas: number
  capacidadHoras: number
  woVencidas: number
  horasReq: number
  horasSinReq: number
  horasWo: number
  /** Suma de la capacidad libre (nunca negativa) de cada persona. */
  horasDisponibles: number
}

export function resumirDashboard(personas: PersonaDashboard[]): ResumenDashboard {
  const resumen: ResumenDashboard = {
    personas: personas.length,
    cargaPromedio: 0,
    enSobrecarga: 0,
    horasComprometidas: 0,
    capacidadHoras: 0,
    woVencidas: 0,
    horasReq: 0,
    horasSinReq: 0,
    horasWo: 0,
    horasDisponibles: 0,
  }
  let sumaPct = 0
  for (const { carga, nivel } of personas) {
    sumaPct += carga.pct_total
    if (nivel === 'sobrecarga') resumen.enSobrecarga += 1
    resumen.horasComprometidas += carga.horas_total
    resumen.capacidadHoras += carga.capacidad_horas
    resumen.woVencidas += carga.wo_vencidas ?? 0
    resumen.horasReq += carga.horas_req
    resumen.horasSinReq += carga.horas_sin_req
    resumen.horasWo += carga.horas_wo
    resumen.horasDisponibles += Math.max(0, carga.capacidad_horas - carga.horas_total)
  }
  resumen.cargaPromedio = personas.length > 0 ? sumaPct / personas.length : 0
  return resumen
}

export interface GrupoCarga {
  nombre: string
  promedio: number
  personas: number
  nivel: NivelCarga
}

/** Carga promedio por grupo; una persona con varios grupos (squads) cuenta en cada uno. */
export function promediarPorGrupo(
  personas: PersonaDashboard[],
  gruposDe: (persona: PersonaDashboard) => string[],
): GrupoCarga[] {
  const acumulado = new Map<string, { suma: number; n: number }>()
  for (const persona of personas) {
    for (const grupo of new Set(gruposDe(persona))) {
      const previo = acumulado.get(grupo) ?? { suma: 0, n: 0 }
      acumulado.set(grupo, { suma: previo.suma + persona.carga.pct_total, n: previo.n + 1 })
    }
  }
  return Array.from(acumulado, ([nombre, { suma, n }]) => ({
    nombre,
    promedio: suma / n,
    personas: n,
    nivel: nivelCarga(suma / n),
  })).sort((a, b) => b.promedio - a.promedio || a.nombre.localeCompare(b.nombre, 'es'))
}

export interface RequerimientoConPersonas {
  id: string
  etiqueta: string
  nombre: string
  personas: number
  /** `null` si el requerimiento no está en la lista cargada. */
  requerimiento: Requerimiento | null
}

/**
 * Requerimientos activos con asignación vigente en el mes entre las personas
 * filtradas, con cuántas personas distintas tiene cada uno (mayor a menor).
 */
export function requerimientosConPersonas(
  personas: PersonaDashboard[],
  requerimientoPorId: Map<string, Requerimiento>,
): RequerimientoConPersonas[] {
  const porReq = new Map<string, Set<string>>()
  for (const persona of personas) {
    for (const asig of persona.carga.asignaciones) {
      if (asig.tipo !== 'activa' || !asig.vigente || !asig.requerimiento_id) continue
      const set = porReq.get(asig.requerimiento_id) ?? new Set<string>()
      set.add(persona.id)
      porReq.set(asig.requerimiento_id, set)
    }
  }
  return Array.from(porReq, ([id, set]) => {
    const requerimiento = requerimientoPorId.get(id) ?? null
    return {
      id,
      etiqueta: requerimiento?.codigo_req ?? `Req. ${id.slice(0, 6)}`,
      nombre: requerimiento?.nombre ?? '',
      personas: set.size,
      requerimiento,
    }
  }).sort((a, b) => b.personas - a.personas || a.etiqueta.localeCompare(b.etiqueta, 'es'))
}

export interface HorasAzureRequerimiento {
  id: string
  etiqueta: string
  nombre: string
  estimadas: number
  trabajadas: number
  restantes: number
}

export interface ResumenAzure {
  conFeature: HorasAzureRequerimiento[]
  sinFeature: RequerimientoConPersonas[]
}

/** Suma las horas de Azure (todas las personas) de la Feature de cada requerimiento. */
export function resumirAzure(
  requerimientos: RequerimientoConPersonas[],
  horasPorFeature: Map<number, HorasAzureFeatureEntry[]>,
): ResumenAzure {
  const conFeature: HorasAzureRequerimiento[] = []
  const sinFeature: RequerimientoConPersonas[] = []
  for (const item of requerimientos) {
    const idAzure = item.requerimiento?.id_azure_hitss ?? null
    if (idAzure === null) {
      sinFeature.push(item)
      continue
    }
    const entradas = horasPorFeature.get(idAzure) ?? []
    conFeature.push({
      id: item.id,
      etiqueta: item.etiqueta,
      nombre: item.nombre,
      estimadas: entradas.reduce((s, e) => s + (e.original_estimate || 0), 0),
      trabajadas: entradas.reduce((s, e) => s + (e.completed_work || 0), 0),
      restantes: entradas.reduce((s, e) => s + (e.remaining_work || 0), 0),
    })
  }
  conFeature.sort((a, b) => b.estimadas - a.estimadas || a.etiqueta.localeCompare(b.etiqueta, 'es'))
  return { conFeature, sinFeature }
}

/** Recorta un nombre largo para el eje de una gráfica (el nombre completo va en el tooltip). */
export function recortar(texto: string, max = 19): string {
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto
}

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

export function nombreMes(mes: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(mes)
  return m && MESES[Number(m[2]) - 1] ? `${MESES[Number(m[2]) - 1]} ${m[1]}` : mes
}

/** Meses ('YYYY-MM') desde 6 antes hasta 5 después del actual; siempre incluye `seleccionado`. */
export function mesesDisponibles(actual: string, seleccionado: string): string[] {
  const m = /^(\d{4})-(\d{2})$/.exec(actual)
  const base = m ? Number(m[1]) * 12 + Number(m[2]) - 1 : 0
  const lista: string[] = []
  for (let d = -6; d <= 5; d += 1) {
    const n = base + d
    lista.push(`${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`)
  }
  if (!lista.includes(seleccionado)) lista.push(seleccionado)
  return lista.sort().reverse()
}
