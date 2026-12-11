// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import type { Persona, Requerimiento } from '../../types'
import { nombreMes } from '../asignaciones/calculoDesarrolladores'
import TablaGananciaRequerimientos from './TablaGananciaRequerimientos'
import { useGananciaBacklog } from './useGananciaBacklog'

interface Props {
  periodos: string[]
  activa: string | null | undefined
  personas: Persona[]
  requerimientos: Requerimiento[]
}

/**
 * Contenedor de la ganancia por requerimiento. Se monta solo con el permiso `asignaciones.ver`
 * (el que exigen sus endpoints), así sin permiso no se hace ninguna petición.
 */
export default function SeccionGanancia({ periodos, activa, personas, requerimientos }: Props) {
  const ganancia = useGananciaBacklog(periodos, activa, personas, requerimientos)
  const vigencia = periodos.length === 1
    ? `Asignación vigente en ${nombreMes(periodos[0])}`
    : `Asignación vigente en alguno de los ${periodos.length} meses seleccionados`
  return (
    <TablaGananciaRequerimientos
      filas={ganancia.filas} total={ganancia.total} vigencia={vigencia}
      cargando={ganancia.cargando} error={ganancia.error}
    />
  )
}
