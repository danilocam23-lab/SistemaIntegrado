// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/**
 * Lógica pura (sin React) del dashboard de desarrolladores: une las personas con
 * la carga del mes (`GET /asignaciones/carga`), aplica los filtros y calcula los
 * KPIs, las agrupaciones, las horas de Azure DevOps del mes por persona y la
 * ganancia por requerimiento (horas de metodología vs. horas de Azure).
 */

import type { Persona, Requerimiento } from '../../types'
import { nivelCarga } from './carga'
import type { NivelCarga } from './carga'
import { ROLES_EXCLUIDOS } from './tipos'
import type { PersonaCargaEquipo } from './tipos'
import type { HorasAzureFeatureEntry } from './useHorasAzurePorFeature'

export const SIN_SQUAD = 'Sin squad'

/** Las horas de la metodología son el 90 % de las horas estimadas del requerimiento. */
export const FACTOR_METODOLOGIA = 0.9

const normalizarEmail = (email: string | null | undefined) => (email ?? '').trim().toLowerCase()

/** Código SC del requerimiento (`solicitud.codigo_sc`), sin espacios; '' si no tiene. */
export const codigoScDe = (req: Requerimiento) => (req.solicitud?.codigo_sc ?? '').trim()

/** Etiqueta de un requerimiento para filtros y tablas: código + nombre recortado. */
export function etiquetaRequerimiento(req: Requerimiento): string {
  const nombre = (req.nombre ?? '').trim()
  return nombre ? `${req.codigo_req} · ${recortar(nombre, 40)}` : req.codigo_req
}

export interface PersonaDashboard {
  id: string
  nombre: string
  /** Correo normalizado (trim + minúsculas) para cruzar con Azure DevOps; '' si no tiene. */
  email: string
  rol: string
  /** Squads vigentes hoy; `[SIN_SQUAD]` si no tiene ninguno. */
  squads: string[]
  carga: PersonaCargaEquipo
  nivel: NivelCarga
}

/**
 * Conjuntos vacíos = sin filtro. `codigosSc`, los códigos SC; `requerimientos`,
 * las etiquetas de `etiquetaRequerimiento`.
 */
export interface FiltrosDashboard {
  codigosSc: Set<string>
  requerimientos: Set<string>
  roles: Set<string>
}

/** `true` si el requerimiento cumple los filtros de código SC y de requerimiento. */
function cumpleFiltroReq(req: Requerimiento, filtros: FiltrosDashboard): boolean {
  return (filtros.codigosSc.size === 0 || filtros.codigosSc.has(codigoScDe(req))) &&
    (filtros.requerimientos.size === 0 || filtros.requerimientos.has(etiquetaRequerimiento(req)))
}

const hayFiltroReq = (filtros: FiltrosDashboard) => filtros.codigosSc.size > 0 || filtros.requerimientos.size > 0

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
      email: normalizarEmail(persona.email),
      rol: persona.rol_operativo,
      squads: squads.length > 0 ? squads : [SIN_SQUAD],
      carga,
      nivel: nivelCarga(carga.pct_total),
    })
  }
  return resultado.sort((a, b) => b.carga.pct_total - a.carga.pct_total || a.nombre.localeCompare(b.nombre, 'es'))
}

/** Ids de requerimientos con asignación activa y vigente en el mes de la persona. */
function requerimientosVigentesDe(persona: PersonaDashboard): Set<string> {
  const ids = new Set<string>()
  for (const asig of persona.carga.asignaciones) {
    if (asig.tipo === 'activa' && asig.vigente && asig.requerimiento_id) ids.add(asig.requerimiento_id)
  }
  return ids
}

export function filtrarPersonas(
  personas: PersonaDashboard[],
  filtros: FiltrosDashboard,
  requerimientoPorId: Map<string, Requerimiento>,
): PersonaDashboard[] {
  const tieneReq = (p: PersonaDashboard) => {
    for (const id of requerimientosVigentesDe(p)) {
      const req = requerimientoPorId.get(id)
      if (req && cumpleFiltroReq(req, filtros)) return true
    }
    return false
  }
  return personas.filter((p) =>
    (filtros.roles.size === 0 || filtros.roles.has(p.rol)) &&
    (!hayFiltroReq(filtros) || tieneReq(p)),
  )
}

export function opcionesRol(personas: PersonaDashboard[]): string[] {
  return Array.from(new Set(personas.map((p) => p.rol))).sort((a, b) => a.localeCompare(b, 'es'))
}

/** Códigos SC distintos de los requerimientos de la aplicación (los vacíos se omiten). */
export function opcionesCodigoSc(requerimientos: Requerimiento[]): string[] {
  const codigos = new Set<string>()
  for (const req of requerimientos) {
    const codigo = codigoScDe(req)
    if (codigo) codigos.add(codigo)
  }
  return Array.from(codigos).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
}

/** Etiquetas de los requerimientos de la aplicación, sin repetir y ordenadas. */
export function opcionesRequerimiento(requerimientos: Requerimiento[]): string[] {
  return Array.from(new Set(requerimientos.map(etiquetaRequerimiento)))
    .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
}

export interface ResumenDashboard {
  personas: number
  /** Horas trabajadas en el mes según Azure DevOps (completed_work) de las personas filtradas. */
  horasAzure: number
  capacidadHoras: number
  woVencidas: number
}

export function resumirDashboard(
  personas: PersonaDashboard[],
  horasAzurePorPersona: Map<string, number>,
): ResumenDashboard {
  const resumen: ResumenDashboard = {
    personas: personas.length,
    horasAzure: 0,
    capacidadHoras: 0,
    woVencidas: 0,
  }
  for (const { id, carga } of personas) {
    resumen.horasAzure += horasAzurePorPersona.get(id) ?? 0
    resumen.capacidadHoras += carga.capacidad_horas
    resumen.woVencidas += carga.wo_vencidas ?? 0
  }
  return resumen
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

/** Requerimientos (con Feature de Azure) sin Feature vinculada entre los activos del mes. */
export function requerimientosSinFeature(requerimientos: RequerimientoConPersonas[]): RequerimientoConPersonas[] {
  return requerimientos.filter((r) => (r.requerimiento?.id_azure_hitss ?? null) === null)
}

/** Aplica los filtros de código SC y requerimiento a la lista de requerimientos (vacíos = todos). */
export function filtrarRequerimientos(
  requerimientos: RequerimientoConPersonas[],
  filtros: FiltrosDashboard,
): RequerimientoConPersonas[] {
  if (!hayFiltroReq(filtros)) return requerimientos
  return requerimientos.filter((r) => r.requerimiento !== null && cumpleFiltroReq(r.requerimiento, filtros))
}

export interface HorasRequerimientoPersona {
  id: string
  codigoSc: string
  codigoReq: string
  nombre: string
  /** Horas completadas en el mes por la persona en la Feature del requerimiento (0 sin Feature o sin correo). */
  horas: number
}

export interface FilaDesarrollador {
  persona: PersonaDashboard
  /** Suma de las horas de sus requerimientos activos vigentes. */
  horas: number
  requerimientos: HorasRequerimientoPersona[]
}

/**
 * Por persona: horas trabajadas en el mes según Azure (`completed_por_mes[mes]`, cruce por
 * email sobre las entradas de la Feature de cada requerimiento activo vigente) y su desglose
 * por requerimiento. Ordenadas por horas descendente.
 */
export function construirCargaDesarrolladores(
  personas: PersonaDashboard[],
  requerimientoPorId: Map<string, Requerimiento>,
  horasPorFeature: Map<number, HorasAzureFeatureEntry[]>,
  mes: string,
): FilaDesarrollador[] {
  const filas: FilaDesarrollador[] = personas.map((persona) => {
    const requerimientos: HorasRequerimientoPersona[] = []
    for (const id of requerimientosVigentesDe(persona)) {
      const req = requerimientoPorId.get(id)
      if (!req) continue
      let horas = 0
      if (persona.email && req.id_azure_hitss !== null) {
        for (const entrada of horasPorFeature.get(req.id_azure_hitss) ?? []) {
          if (normalizarEmail(entrada.email) === persona.email) horas += entrada.completed_por_mes?.[mes] ?? 0
        }
      }
      requerimientos.push({ id, codigoSc: codigoScDe(req), codigoReq: req.codigo_req, nombre: (req.nombre ?? '').trim(), horas })
    }
    requerimientos.sort((a, b) =>
      b.horas - a.horas ||
      a.codigoSc.localeCompare(b.codigoSc, 'es', { numeric: true }) ||
      a.codigoReq.localeCompare(b.codigoReq, 'es', { numeric: true }))
    return { persona, horas: requerimientos.reduce((s, r) => s + r.horas, 0), requerimientos }
  })
  return filas.sort((a, b) => b.horas - a.horas || a.persona.nombre.localeCompare(b.persona.nombre, 'es'))
}

export interface CifrasGanancia {
  /** Suma de `total_horas_estimadas`. */
  estimadas: number
  /** Estimadas × `FACTOR_METODOLOGIA`. */
  metodologia: number
  /** completed_work total acumulado de la(s) Feature(s) (todos los emails y meses). */
  azure: number
  /** Metodología − Azure. */
  diferencia: number
}

export interface FilaGananciaRequerimiento extends CifrasGanancia {
  id: string
  codigoSc: string
  codigoReq: string
  nombre: string
  /** `id_azure_hitss`; `null` = sin Feature (aporta 0 horas Azure). */
  idAzure: number | null
}

function calcularCifras(estimadas: number, azure: number): CifrasGanancia {
  const metodologia = estimadas * FACTOR_METODOLOGIA
  return { estimadas, metodologia, azure, diferencia: Math.round((metodologia - azure) * 100) / 100 }
}

/**
 * Una fila por requerimiento (sin agrupar), ordenadas por código SC y luego por
 * requerimiento. Los requerimientos sin Feature aportan 0 horas Azure.
 */
export function construirGananciaRequerimientos(
  requerimientos: RequerimientoConPersonas[],
  horasPorFeature: Map<number, HorasAzureFeatureEntry[]>,
): FilaGananciaRequerimiento[] {
  const filas: FilaGananciaRequerimiento[] = []
  for (const item of requerimientos) {
    const req = item.requerimiento
    if (!req) continue
    const entradas = req.id_azure_hitss !== null ? horasPorFeature.get(req.id_azure_hitss) ?? [] : []
    const azure = entradas.reduce((s, e) => s + (e.completed_work || 0), 0)
    filas.push({
      id: req.id,
      codigoSc: codigoScDe(req),
      codigoReq: req.codigo_req,
      nombre: (req.nombre ?? '').trim(),
      idAzure: req.id_azure_hitss,
      ...calcularCifras(req.total_horas_estimadas ?? 0, azure),
    })
  }
  return filas.sort((a, b) =>
    a.codigoSc.localeCompare(b.codigoSc, 'es', { numeric: true }) ||
    a.codigoReq.localeCompare(b.codigoReq, 'es', { numeric: true }))
}

/** Fila de totales de la tabla «Ganancia por requerimiento». */
export function totalizarGanancia(filas: FilaGananciaRequerimiento[]): CifrasGanancia {
  return calcularCifras(filas.reduce((s, f) => s + f.estimadas, 0), filas.reduce((s, f) => s + f.azure, 0))
}

/** Recorta un nombre largo para el eje de una gráfica (el nombre completo va en el tooltip). */
export function recortar(texto: string, max = 19): string {
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto
}

export const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

export function nombreMes(mes: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(mes)
  return m && MESES[Number(m[2]) - 1] ? `${MESES[Number(m[2]) - 1]} ${m[1]}` : mes
}

/** Años seleccionables (descendente): 5 antes y 1 después del actual; siempre incluye `seleccionado`. */
export function anosDisponibles(actual: string, seleccionado: string): string[] {
  const base = Number(actual)
  const lista = new Set<string>([seleccionado])
  for (let d = -5; d <= 1; d += 1) lista.add(String(base + d))
  return Array.from(lista).sort().reverse()
}
