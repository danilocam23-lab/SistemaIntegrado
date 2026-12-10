// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/**
 * Lógica pura (sin React) del dashboard de desarrolladores: une las personas con
 * la carga del mes (`GET /asignaciones/carga`), aplica los filtros y calcula los
 * KPIs, las agrupaciones, las horas de Azure DevOps del mes por persona y la
 * ganancia por requerimiento (horas de metodología vs. horas de Azure).
 */

import type { Persona, Requerimiento } from '../../types'
import { ROLES_EXCLUIDOS } from './tipos'
import type { PersonaCargaEquipo } from './tipos'
import type { HorasAzureFeatureEntry } from './useHorasAzurePorFeature'
import type { HorasAzurePersona } from './useHorasAzurePorPersona'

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

/** Requerimiento completo para tablas: `codigo_req · nombre`. */
const etiquetaCompleta = (req: Requerimiento) => {
  const nombre = (req.nombre ?? '').trim()
  return nombre ? `${req.codigo_req} · ${nombre}` : req.codigo_req
}

export interface PersonaDashboard {
  id: string
  nombre: string
  /** Correo normalizado (trim + minúsculas) para cruzar con Azure DevOps; '' si no tiene. */
  email: string
  rol: string
  /** Carga del mes; `null` si la persona no tiene carga calculada (capacidad y WO = 0). */
  carga: PersonaCargaEquipo | null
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

/**
 * Personas con rol operativo (sin `ROLES_EXCLUIDOS`) de la aplicación activa vigentes en `mes`
 * ('YYYY-MM'): las activas y las inactivas cuyo mes de desvinculación es >= `mes`. No exige
 * carga: si no la tienen, `carga` queda en `null`.
 */
export function construirPersonas(
  personas: Persona[],
  cargaPorPersona: Map<string, PersonaCargaEquipo> | null,
  mes: string,
): PersonaDashboard[] {
  const resultado: PersonaDashboard[] = []
  for (const persona of personas) {
    if (!persona.rol_operativo || ROLES_EXCLUIDOS.includes(persona.rol_operativo)) continue
    if (!persona.activo) {
      const mesBaja = (persona.fecha_efecto_desactivacion ?? persona.fecha_desactivacion)?.slice(0, 7)
      if (!mesBaja || mes > mesBaja) continue
    }
    resultado.push({
      id: persona.id,
      nombre: persona.nombre,
      email: normalizarEmail(persona.email),
      rol: persona.rol_operativo,
      carga: cargaPorPersona?.get(persona.id) ?? null,
    })
  }
  return resultado.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/** Filtra por rol. Los filtros de código SC / requerimiento actúan sobre las filas de `construirCargaDesarrolladores`. */
export function filtrarPersonas(personas: PersonaDashboard[], filtros: FiltrosDashboard): PersonaDashboard[] {
  return personas.filter((p) => filtros.roles.size === 0 || filtros.roles.has(p.rol))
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
    resumen.capacidadHoras += carga?.capacidad_horas ?? 0
    resumen.woVencidas += carga?.wo_vencidas ?? 0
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
    for (const asig of persona.carga?.asignaciones ?? []) {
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

export interface HorasFeaturePersona {
  /** Clave única de la fila dentro de la persona. */
  clave: string
  tipo: 'requerimiento' | 'feature' | 'sin_feature'
  /** Código SC y requerimiento (código · nombre) si la Feature está vinculada a un requerimiento. */
  codigoSc: string
  requerimiento: string
  /** `Feature <id> · <título>` si no está vinculada; 'Sin Feature (soporte y otras tareas)' si no hay Feature. */
  descripcion: string
  /** Feature de Azure de la fila (`null` = sin Feature). */
  featureId: number | null
  /** completed_work de la persona en el mes. */
  horas: number
  items: number
}

export interface FilaDesarrollador {
  persona: PersonaDashboard
  /** completed_work del mes de la persona (suma de sus filas). */
  horas: number
  items: number
  filas: HorasFeaturePersona[]
}

export interface CorreoSinPersona {
  /** Correo normalizado; '' si Azure no lo trae (tareas sin asignar). */
  email: string
  horas: number
  items: number
}

export interface CorreosSinPersona {
  correos: number
  horas: number
  /** Detalle por correo, ordenado por horas descendente. */
  detalle: CorreoSinPersona[]
}

/**
 * Por persona de la aplicación: horas del mes según Azure (`/azdo/esquema/horas-por-persona`,
 * cruce por email), con y sin Feature. El desglose por Feature se liga a un requerimiento por
 * `id_azure_hitss` (se consideran TODOS los requerimientos). Con filtros de código SC /
 * requerimiento, solo quedan las filas de requerimientos que los cumplen (y se ocultan las
 * personas sin filas). Ordenadas por horas descendente.
 */
export function construirCargaDesarrolladores(
  personas: PersonaDashboard[],
  requerimientos: Requerimiento[],
  horasPorEmail: Map<string, HorasAzurePersona>,
  filtros: FiltrosDashboard,
): FilaDesarrollador[] {
  const requerimientoPorFeature = new Map<number, Requerimiento>()
  for (const req of requerimientos) {
    if (req.id_azure_hitss !== null && !requerimientoPorFeature.has(req.id_azure_hitss)) {
      requerimientoPorFeature.set(req.id_azure_hitss, req)
    }
  }
  const filtrando = hayFiltroReq(filtros)
  const resultado: FilaDesarrollador[] = []
  for (const persona of personas) {
    const entrada = persona.email ? horasPorEmail.get(persona.email) : undefined
    const filas: HorasFeaturePersona[] = []
    for (const f of entrada?.por_feature ?? []) {
      const req = f.feature_id !== null ? requerimientoPorFeature.get(f.feature_id) : undefined
      if (filtrando && !(req && cumpleFiltroReq(req, filtros))) continue
      if (req) {
        filas.push({
          clave: `feature-${f.feature_id}`, tipo: 'requerimiento', codigoSc: codigoScDe(req),
          requerimiento: etiquetaCompleta(req), descripcion: '', featureId: f.feature_id, horas: f.completed_work, items: f.items,
        })
      } else if (f.feature_id !== null) {
        filas.push({
          clave: `feature-${f.feature_id}`, tipo: 'feature', codigoSc: '', requerimiento: '',
          descripcion: `Feature ${f.feature_id}${f.titulo ? ` · ${f.titulo}` : ''}`, featureId: f.feature_id, horas: f.completed_work, items: f.items,
        })
      } else {
        filas.push({
          clave: 'sin-feature', tipo: 'sin_feature', codigoSc: '', requerimiento: '',
          descripcion: 'Sin Feature (soporte y otras tareas)', featureId: null, horas: f.completed_work, items: f.items,
        })
      }
    }
    if (filtrando && filas.length === 0) continue
    filas.sort((a, b) => b.horas - a.horas || a.clave.localeCompare(b.clave))
    resultado.push({
      persona,
      horas: filas.reduce((s, r) => s + r.horas, 0),
      items: filas.reduce((s, r) => s + r.items, 0),
      filas,
    })
  }
  return resultado.sort((a, b) => b.horas - a.horas || a.persona.nombre.localeCompare(b.persona.nombre, 'es'))
}

/** Correos de Azure con horas en el mes que no corresponden a ninguna persona de la aplicación activa. */
export function correosAzureSinPersona(
  personas: PersonaDashboard[],
  horasPorEmail: Map<string, HorasAzurePersona>,
): CorreosSinPersona {
  const conocidos = new Set(personas.map((p) => p.email).filter(Boolean))
  const detalle: CorreoSinPersona[] = []
  for (const [email, entrada] of horasPorEmail) {
    if (conocidos.has(email) || entrada.completed_work <= 0) continue
    detalle.push({ email, horas: entrada.completed_work, items: entrada.items })
  }
  detalle.sort((a, b) => b.horas - a.horas || a.email.localeCompare(b.email))
  return { correos: detalle.length, horas: detalle.reduce((s, d) => s + d.horas, 0), detalle }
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
