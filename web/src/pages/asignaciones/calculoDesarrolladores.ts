// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/**
 * Lógica pura (sin React) del dashboard de desarrolladores: une las personas con
 * la carga del mes (`GET /asignaciones/carga`), aplica los filtros y calcula los
 * KPIs, las agrupaciones, las horas de Azure DevOps del mes por persona y la
 * ganancia por requerimiento (horas de metodología vs. horas de Azure).
 */

import type { Persona, Requerimiento } from '../../types'
import { ETIQUETA_NIVEL, nivelCarga } from './carga'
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
 * Conjuntos vacíos = sin filtro. `niveles` guarda las etiquetas de `ETIQUETA_NIVEL`;
 * `codigosSc`, los códigos SC; `requerimientos`, las etiquetas de `etiquetaRequerimiento`.
 */
export interface FiltrosDashboard {
  codigosSc: Set<string>
  requerimientos: Set<string>
  roles: Set<string>
  niveles: Set<string>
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
    (filtros.niveles.size === 0 || filtros.niveles.has(ETIQUETA_NIVEL[p.nivel])) &&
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
  /** Promedio simple de `pct_total` de las personas filtradas. */
  cargaPromedio: number
  enSobrecarga: number
  /** Horas trabajadas en el mes según Azure DevOps (completed_work) de las personas filtradas. */
  horasAzure: number
  capacidadHoras: number
  woVencidas: number
  horasSinReq: number
  horasWo: number
  /** Suma de la capacidad libre (nunca negativa) de cada persona. */
  horasDisponibles: number
}

export function resumirDashboard(
  personas: PersonaDashboard[],
  horasAzurePorPersona: Map<string, number>,
): ResumenDashboard {
  const resumen: ResumenDashboard = {
    personas: personas.length,
    cargaPromedio: 0,
    enSobrecarga: 0,
    horasAzure: 0,
    capacidadHoras: 0,
    woVencidas: 0,
    horasSinReq: 0,
    horasWo: 0,
    horasDisponibles: 0,
  }
  let sumaPct = 0
  for (const { id, carga, nivel } of personas) {
    sumaPct += carga.pct_total
    if (nivel === 'sobrecarga') resumen.enSobrecarga += 1
    resumen.horasAzure += horasAzurePorPersona.get(id) ?? 0
    resumen.capacidadHoras += carga.capacidad_horas
    resumen.woVencidas += carga.wo_vencidas ?? 0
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

/**
 * Horas trabajadas (completed_work) en el mes por persona según Azure: suma de
 * `completed_por_mes[mes]` de las entradas cuyo email coincide con el de la persona,
 * en las Features de sus requerimientos activos vigentes. Personas sin correo cuentan 0.
 */
export function horasAzureMesPorPersona(
  personas: PersonaDashboard[],
  requerimientoPorId: Map<string, Requerimiento>,
  horasPorFeature: Map<number, HorasAzureFeatureEntry[]>,
  mes: string,
): Map<string, number> {
  const resultado = new Map<string, number>()
  for (const persona of personas) {
    let total = 0
    if (persona.email) {
      const features = new Set<number>()
      for (const id of requerimientosVigentesDe(persona)) {
        const idAzure = requerimientoPorId.get(id)?.id_azure_hitss ?? null
        if (idAzure !== null) features.add(idAzure)
      }
      for (const idAzure of features) {
        for (const entrada of horasPorFeature.get(idAzure) ?? []) {
          if (normalizarEmail(entrada.email) === persona.email) total += entrada.completed_por_mes?.[mes] ?? 0
        }
      }
    }
    resultado.set(persona.id, total)
  }
  return resultado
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
