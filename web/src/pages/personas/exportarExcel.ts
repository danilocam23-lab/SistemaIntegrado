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
 * comparten squad), LT_HITSS de cada squad, persona, número de cédula, correo electrónico alternativo,
 * rol y estado.
 */
export function exportarPersonasExcel(filtradas: Persona[], todas: Persona[], squads: Squad[]): void {
  const lideres = todas.filter((x) => x.activo && REGEX_LIDER_PRACTICA.test(normalizarRol(x.rol_operativo)))
  const personaPorId = new Map(todas.map((x) => [x.id, x]))
  const squadPorNombre = new Map(squads.map((s) => [s.nombre, s]))

  /** Personas únicas (por id), conservando el orden. */
  const unicas = (lista: Array<Persona | undefined>): Persona[] =>
    Array.from(new Map(lista.filter((x): x is Persona => !!x).map((x) => [x.id, x])).values())
  /** Códigos en el mismo orden que los nombres; '—' si a alguna persona le falta el código. */
  const codigos = (lista: Persona[]): string => lista.map((x) => x.codigo_empleado || '—').join(', ')
  const nombres = (lista: Persona[]): string => unir(lista.map((x) => x.nombre))

  const filas = filtradas.map((p) => {
    const susSquads = p.squads ?? []
    const lider = unicas(
      lideres.filter((l) => l.id !== p.id && (l.squads ?? []).some((s) => susSquads.includes(s))),
    )
    const lt = unicas(
      susSquads.map((s) => {
        const id = squadPorNombre.get(s)?.lt_hitss_id
        return id ? personaPorId.get(id) : undefined
      }),
    )
    return {
      'Código de empleado (Líder de práctica)': codigos(lider),
      'Líder de práctica': nombres(lider),
      'Código de empleado (LT_HITSS)': codigos(lt),
      LT_HITSS: nombres(lt),
      'Código de empleado (Persona)': p.codigo_empleado ?? '',
      Persona: p.nombre,
      'Número de cédula': p.cedula ?? '',
      'Correo electrónico alternativo': p.email_alternativo ?? '',
      Rol: p.rol_operativo ?? '',
      Squad: susSquads.join(', '),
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
