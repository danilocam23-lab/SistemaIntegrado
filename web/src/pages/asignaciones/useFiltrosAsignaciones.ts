// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useEffect, useState } from 'react'
import { FILTROS_INICIALES } from './tipos'
import { mesActualColombia } from './anosAsignaciones'
import type { FiltrosAsignaciones } from './tipos'

export const CLAVE_FILTROS_ASIGNACIONES = 'asignaciones.filtros.v1'

function leer(): FiltrosAsignaciones {
  try {
    const crudo = window.sessionStorage.getItem(CLAVE_FILTROS_ASIGNACIONES)
    if (!crudo) return FILTROS_INICIALES
    const dato = JSON.parse(crudo) as Partial<FiltrosAsignaciones>
    return {
      ...FILTROS_INICIALES,
      vista: dato.vista === 'personas' ? 'personas' : 'actas',
      anos: Array.isArray(dato.anos) && dato.anos.every((ano) => typeof ano === 'string' && /^\d{4}$/.test(ano))
        ? Array.from(new Set(dato.anos))
        : [...FILTROS_INICIALES.anos],
      estado: typeof dato.estado === 'string' ? dato.estado : FILTROS_INICIALES.estado,
      persona: typeof dato.persona === 'string' ? dato.persona : FILTROS_INICIALES.persona,
      requerimiento: typeof dato.requerimiento === 'string' ? dato.requerimiento : '',
      mostrar: dato.mostrar === 'alerta' || dato.mostrar === 'prioridad' ? dato.mostrar : 'todo',
      orden: dato.orden === 'nombre' ? 'nombre' : 'carga',
      mes: typeof dato.mes === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(dato.mes) ? dato.mes : mesActualColombia(),
    }
  } catch {
    return FILTROS_INICIALES
  }
}

/**
 * Filtros y pestaña de la pantalla, guardados en `sessionStorage`: sobreviven a
 * cambiar de pestaña, navegar y recargar, solo en este navegador. Comparten las
 * dos pestañas (Por Actas / Por Personas).
 */
export function useFiltrosAsignaciones() {
  const [filtros, setFiltros] = useState<FiltrosAsignaciones>(leer)

  useEffect(() => {
    try {
      window.sessionStorage.setItem(CLAVE_FILTROS_ASIGNACIONES, JSON.stringify(filtros))
    } catch {
      // sessionStorage no disponible (modo privado estricto): se ignora, solo se pierde la persistencia.
    }
  }, [filtros])

  const actualizar = useCallback((parcial: Partial<FiltrosAsignaciones>) => {
    setFiltros((previo) => ({ ...previo, ...parcial }))
  }, [])

  const limpiar = useCallback(() => {
    setFiltros((previo) => ({
      ...previo,
      anos: [],
      estado: FILTROS_INICIALES.estado,
      persona: FILTROS_INICIALES.persona,
      requerimiento: FILTROS_INICIALES.requerimiento,
      mostrar: FILTROS_INICIALES.mostrar,
      mes: mesActualColombia(),
    }))
  }, [])

  // Se calcula en el momento: el mes en curso puede cambiar con la pestaña abierta.
  const mesEnCurso = mesActualColombia()

  const hayFiltros =
    filtros.anos.length > 0 ||
    filtros.estado !== FILTROS_INICIALES.estado ||
    filtros.persona !== FILTROS_INICIALES.persona ||
    filtros.requerimiento.trim() !== '' ||
    filtros.mostrar !== FILTROS_INICIALES.mostrar ||
    filtros.mes !== mesEnCurso

  const nFiltros =
    (filtros.anos.length > 0 ? 1 : 0) +
    (filtros.estado !== FILTROS_INICIALES.estado ? 1 : 0) +
    (filtros.persona !== FILTROS_INICIALES.persona ? 1 : 0) +
    (filtros.requerimiento.trim() !== '' ? 1 : 0) +
    (filtros.mostrar !== FILTROS_INICIALES.mostrar ? 1 : 0) +
    (filtros.mes !== mesEnCurso ? 1 : 0)

  return { filtros, actualizar, limpiar, hayFiltros, nFiltros }
}
