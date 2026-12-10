// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/**
 * Lógica pura (sin React) del dashboard de desarrolladores: une las personas con
 * la carga del mes (`GET /asignaciones/carga`), aplica los filtros y calcula los
 * KPIs, las agrupaciones, las horas de Azure DevOps del mes por persona y la
 * ganancia por acta (horas de metodología vs. horas de Azure).
 */

import type { Acta, Persona, Requerimiento } from '../../types'
import { ETIQUETA_NIVEL, nivelCarga } from './carga'
import type { NivelCarga } from './carga'
import { ROLES_EXCLUIDOS } from './tipos'
import type { PersonaCargaEquipo } from './tipos'
import type { HorasAzureFeatureEntry } from './useHorasAzurePorFeature'

export const SIN_SQUAD = 'Sin squad'
export const SIN_ACTA = 'Sin acta'

/** Las horas de la metodología son el 90 % de las horas estimadas del requerimiento. */
export const FACTOR_METODOLOGIA = 0.9

const normalizarEmail = (email: string | null | undefined) => (email ?? '').trim().toLowerCase()

/** Clave de comparación de un acta (sin importar mayúsculas ni espacios); vacía = «Sin acta». */
const claveActa = (texto: string | null | undefined) => (texto ?? '').trim().toLowerCase() || SIN_ACTA.toLowerCase()

/** Etiqueta del acta de un requerimiento (`Requerimiento.acta_trabajo`) o «Sin acta». */
export const etiquetaActaDe = (req: Requerimiento) => req.acta_trabajo?.trim() || SIN_ACTA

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

/** Conjuntos vacíos = sin filtro. `niveles` guarda las etiquetas de `ETIQUETA_NIVEL`; `actas`, las etiquetas de acta. */
export interface FiltrosDashboard {
  actas: Set<string>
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
  const clavesActas = new Set(Array.from(filtros.actas, (a) => claveActa(a)))
  const tieneActa = (p: PersonaDashboard) => {
    for (const id of requerimientosVigentesDe(p)) {
      const req = requerimientoPorId.get(id)
      if (req && clavesActas.has(claveActa(req.acta_trabajo))) return true
    }
    return false
  }
  return personas.filter((p) =>
    (filtros.roles.size === 0 || filtros.roles.has(p.rol)) &&
    (filtros.niveles.size === 0 || filtros.niveles.has(ETIQUETA_NIVEL[p.nivel])) &&
    (filtros.actas.size === 0 || tieneActa(p)),
  )
}

export function opcionesRol(personas: PersonaDashboard[]): string[] {
  return Array.from(new Set(personas.map((p) => p.rol))).sort((a, b) => a.localeCompare(b, 'es'))
}

/** Actas de la aplicación (`/actas`) más las que figuran en sus requerimientos, sin repetir; incluye «Sin acta» primero. */
export function opcionesActa(actas: Acta[], requerimientos: Requerimiento[]): string[] {
  const porClave = new Map<string, string>()
  const agregar = (texto: string | null | undefined) => {
    const limpio = (texto ?? '').trim()
    if (limpio && !porClave.has(claveActa(limpio))) porClave.set(claveActa(limpio), limpio)
  }
  for (const acta of actas) agregar(acta.codigo)
  for (const req of requerimientos) agregar(req.acta_trabajo)
  porClave.delete(claveActa(SIN_ACTA))
  return [SIN_ACTA, ...Array.from(porClave.values()).sort((a, b) => a.localeCompare(b, 'es'))]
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

/** Aplica el filtro de actas a la lista de requerimientos (vacío = todos). */
export function filtrarRequerimientosPorActa(
  requerimientos: RequerimientoConPersonas[],
  actas: Set<string>,
): RequerimientoConPersonas[] {
  if (actas.size === 0) return requerimientos
  const claves = new Set(Array.from(actas, (a) => claveActa(a)))
  return requerimientos.filter((r) => r.requerimiento !== null && claves.has(claveActa(r.requerimiento.acta_trabajo)))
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

export interface FilaGananciaActa {
  acta: string
  requerimientos: number
  /** Suma de `total_horas_estimadas` de los requerimientos del acta. */
  estimadas: number
  /** Estimadas × `FACTOR_METODOLOGIA`. */
  metodologia: number
  /** completed_work total acumulado de las Features de los requerimientos (todos los emails y meses). */
  azure: number
  /** Metodología − Azure. */
  diferencia: number
  conGanancia: boolean
}

function completarFila(acta: string, requerimientos: number, estimadas: number, azure: number): FilaGananciaActa {
  const metodologia = estimadas * FACTOR_METODOLOGIA
  const diferencia = Math.round((metodologia - azure) * 100) / 100
  return { acta, requerimientos, estimadas, metodologia, azure, diferencia, conGanancia: diferencia > 0 }
}

/**
 * Una fila por acta de los requerimientos dados (los sin acta van a «Sin acta»; los sin
 * Feature aportan 0 horas Azure). Con `actas` no vacío solo se incluyen esas actas.
 */
export function construirGananciaActas(
  requerimientos: RequerimientoConPersonas[],
  horasPorFeature: Map<number, HorasAzureFeatureEntry[]>,
  actas: Set<string>,
): FilaGananciaActa[] {
  const claves = new Set(Array.from(actas, (a) => claveActa(a)))
  const grupos = new Map<string, { acta: string; n: number; estimadas: number; azure: number }>()
  for (const item of requerimientos) {
    const req = item.requerimiento
    if (!req) continue
    const clave = claveActa(req.acta_trabajo)
    if (claves.size > 0 && !claves.has(clave)) continue
    const grupo = grupos.get(clave) ?? { acta: etiquetaActaDe(req), n: 0, estimadas: 0, azure: 0 }
    grupo.n += 1
    grupo.estimadas += req.total_horas_estimadas ?? 0
    const entradas = req.id_azure_hitss !== null ? horasPorFeature.get(req.id_azure_hitss) ?? [] : []
    grupo.azure += entradas.reduce((s, e) => s + (e.completed_work || 0), 0)
    grupos.set(clave, grupo)
  }
  const sinActa = SIN_ACTA.toLowerCase()
  return Array.from(grupos, ([clave, g]) => ({ clave, fila: completarFila(g.acta, g.n, g.estimadas, g.azure) }))
    .sort((a, b) =>
      (a.clave === sinActa ? 1 : 0) - (b.clave === sinActa ? 1 : 0) || a.fila.acta.localeCompare(b.fila.acta, 'es'))
    .map((x) => x.fila)
}

/** Fila de totales de la tabla «Ganancia por acta». */
export function totalizarGananciaActas(filas: FilaGananciaActa[]): FilaGananciaActa {
  return completarFila(
    'Total',
    filas.reduce((s, f) => s + f.requerimientos, 0),
    filas.reduce((s, f) => s + f.estimadas, 0),
    filas.reduce((s, f) => s + f.azure, 0),
  )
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
