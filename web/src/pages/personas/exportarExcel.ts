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

/**
 * Exporta a Excel el listado filtrado con: código de empleado, líder de práctica (activos con ese rol que
 * comparten squad), LT_HITSS de cada squad, persona, rol y estado.
 */
export function exportarPersonasExcel(filtradas: Persona[], todas: Persona[], squads: Squad[]): void {
  const lideres = todas.filter((x) => x.activo && REGEX_LIDER_PRACTICA.test(normalizarRol(x.rol_operativo)))
  const nombrePorId = new Map(todas.map((x) => [x.id, x.nombre]))
  const squadPorNombre = new Map(squads.map((s) => [s.nombre, s]))

  const filas = filtradas.map((p) => {
    const susSquads = p.squads ?? []
    const lider = lideres
      .filter((l) => l.id !== p.id && (l.squads ?? []).some((s) => susSquads.includes(s)))
      .map((l) => l.nombre)
    const lt = susSquads.map((s) => {
      const id = squadPorNombre.get(s)?.lt_hitss_id
      return id ? nombrePorId.get(id) : undefined
    })
    return {
      'Código de empleado': p.codigo_empleado ?? '',
      'Líder de práctica': unir(lider),
      LT_HITSS: unir(lt),
      Persona: p.nombre,
      Rol: p.rol_operativo ?? '',
      Activa: p.activo ? 'Sí' : 'No',
    }
  })
  const hoja = XLSX.utils.json_to_sheet(filas)
  hoja['!cols'] = [{ wch: 20 }, { wch: 32 }, { wch: 32 }, { wch: 32 }, { wch: 16 }, { wch: 8 }]
  const libro = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(libro, hoja, 'Personas')
  const fecha = new Date().toISOString().slice(0, 10)
  analitica.exportar('personas_excel', () => XLSX.writeFile(libro, `personas_${fecha}.xlsx`))
}
