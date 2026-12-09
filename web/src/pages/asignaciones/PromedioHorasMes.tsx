// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { formatearHorasAprox } from './carga'
import type { AsignacionCargaEquipo } from './tipos'

interface Props {
  /** Detalle de la asignación en el mes según el servidor; `undefined` = sin dato (se usa el local). */
  detalle: AsignacionCargaEquipo | undefined
  /** Horas según el cálculo local (capacidad × %), solo si no hay dato del servidor. */
  horasLocal: number
}

/**
 * "Promedio h/mes" de una asignación: horas del mes del servidor (según su
 * vigencia desde `fecha_inicio`) con el promedio diario en el `title`. Las
 * asignaciones de requerimientos no activos ("otros") se marcan como "no cuenta".
 */
export function PromedioHorasMes({ detalle, horasLocal }: Props) {
  if (!detalle) {
    return <span title={`${horasLocal.toFixed(1)} h`}>{formatearHorasAprox(horasLocal)} h</span>
  }
  const detalleTexto = `${detalle.promedio_dia.toFixed(2)} h/día · desde ${detalle.fecha_inicio ?? 'inicio de mes'} · ${detalle.dias_vigentes} días hábiles`
  if (detalle.tipo === 'otros') {
    return (
      <span className="text-slate-400" title={`Requerimiento no activo: no cuenta en la carga · ${detalleTexto}`}>
        no cuenta
      </span>
    )
  }
  return <span title={detalleTexto}>{formatearHorasAprox(detalle.horas_mes)} h</span>
}
