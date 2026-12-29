// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import * as XLSX from 'xlsx'
import { analitica } from '../../analitica'
import type { Persona, Squad } from '../../types'

/** Normaliza un rol: sin tildes, en minúsculas y con `_` como espacio. */
function normalizarRol(rol: string | null | undefined): string {
  return (rol ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .trim()
}

const REGEX_LIDER_PRACTICA = /^lider\s*(de\s*)?practica$/

/** Une nombres únicos y no vacíos con ", ". */
function unir(nombres: Array<string | null | undefined>): string {
  return Array.from(new Set(nombres.filter((n): n is string => !!n))).join(', ')
}

/** ¿La persona tiene el rol operativo LT_EPM? (misma normalización que usa la exportación). */
export function esPersonaEpm(p: Persona): boolean {
  return normalizarRol(p.rol_operativo) === 'lt epm'
}

/** Opciones de la exportación a Excel. */
export interface OpcionesExportarPersonas {
  /** Si es `false`, el Excel no incluye personas con rol LT_EPM. */
  incluirEpm: boolean
}

/**
 * Exporta a Excel el listado filtrado con: código de empleado, líder de práctica (solo activos con ese rol
 * que comparten squad), LT_HITSS (unión, sin duplicados, de los `lt_hitss_id` de sus squads y de las personas
 * activas con rol LT_HITSS que comparten squad; solo activos y sin la propia persona), persona, número de cédula, correo
 * electrónico alternativo, rol y estado. Con `incluirEpm: false` se omiten las personas LT_EPM.
 */
export function exportarPersonasExcel(
  filtradas: Persona[],
  todas: Persona[],
  squads: Squad[],
  opciones: OpcionesExportarPersonas = { incluirEpm: true },
): void {
  const aExportar = opciones.incluirEpm ? filtradas : filtradas.filter((p) => !esPersonaEpm(p))
  const lideres = todas.filter((x) => x.activo && REGEX_LIDER_PRACTICA.test(normalizarRol(x.rol_operativo)))
  const ltHitss = todas.filter((x) => x.activo && normalizarRol(x.rol_operativo) === 'lt hitss')
  const personaPorId =new Map(todas.map((x) => [x.id, x]))
  const squadPorNombre = new Map(squads.map((s) => [s.nombre, s]))

  /** Personas únicas (por id), conservando el orden. */
  const unicas = (lista: Array<Persona | undefined>): Persona[] =>
    Array.from(new Map(lista.filter((x): x is Persona => !!x).map((x) => [x.id, x])).values())
  /** Códigos no vacíos y únicos, separados por ", "; '' si ninguna persona tiene código. */
  const codigos = (lista: Persona[]): string => unir(lista.map((x) => x.codigo_empleado?.trim()))
  /** Texto limpio: '' ante null/undefined/vacío. */
  const texto = (v: string | null | undefined): string => v?.trim() ?? ''
  const nombres = (lista: Persona[]): string => unir(lista.map((x) => x.nombre))

  const filas = aExportar.map((p) => {
    const susSquads = p.squads ?? []
    const lider = unicas(
      lideres.filter((l) => l.id !== p.id && (l.squads ?? []).some((s) => susSquads.includes(s))),
    )
    // a) LT_HITSS asignado en cada squad (si existe y está activo)
    const ltDeSquad = susSquads.map((s) => {
      const id = squadPorNombre.get(s)?.lt_hitss_id
      const lt = id ? personaPorId.get(id) : undefined
      return lt?.activo ? lt : undefined
    })
    // b) personas activas con rol LT_HITSS que comparten squad con la fila
    const ltPorRol = ltHitss.filter((l) => (l.squads ?? []).some((s) => susSquads.includes(s)))
    const lt = unicas([...ltDeSquad, ...ltPorRol]).filter((l) => l.id !== p.id)
    return {
      'Código de empleado (Líder de práctica)': codigos(lider),
      'Líder de práctica': nombres(lider),
      'Código de empleado (LT_HITSS)': codigos(lt),
      LT_HITSS: nombres(lt),
      'Código de empleado (Persona)': texto(p.codigo_empleado),
      Persona: texto(p.nombre),
      'Número de cédula': texto(p.cedula),
      'Correo electrónico alternativo': texto(p.email_alternativo),
      Rol: texto(p.rol_operativo),
      Squad: unir(susSquads.map((s) => s?.trim())),
      Activa: p.activo ? 'Sí' : 'No',
    }
  })
  const hoja = XLSX.utils.json_to_sheet(filas)
  hoja['!cols'] = [
    { wch: 24 }, { wch: 32 }, { wch: 24 }, { wch: 32 }, { wch: 24 }, { wch: 32 }, { wch: 18 }, { wch: 32 }, { wch: 16 }, { wch: 28 }, { wch: 8 },
  ]
  const libro = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(libro, hoja, 'Personas')
  const fecha = new Date().toISOString().slice(0, 10)
  analitica.exportar('personas_excel', () => XLSX.writeFile(libro, `personas_${fecha}.xlsx`))
}
