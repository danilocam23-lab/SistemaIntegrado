// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { cx } from '../../components/ui'
import { formatearPct } from './carga'
import type { CargaPersona } from './carga'
import { MedidorCarga } from './MedidorCarga'

interface Props {
  carga: CargaPersona
  tamano?: 'sm' | 'md'
  /** Leyenda de segmentos bajo la barra "Req" (solo en la tarjeta de la persona). */
  leyenda?: boolean
  etiqueta?: string
  className?: string
}

/**
 * Dos medidores por persona: "Req" (requerimientos activos + sin requerimiento)
 * y "WO" (soporte), cada uno con su barra. El nivel/color de ambas barras sale
 * del total (Req + WO), que es lo que dispara la alerta de sobrecarga. Sin dato
 * del servidor (cálculo local, sin WO) se muestra un solo medidor, como antes.
 */
export function MedidorCargaDoble({ carga, tamano = 'sm', leyenda = false, etiqueta, className }: Props) {
  if (!carga.servidor) {
    return (
      <MedidorCarga
        activa={carga.activa}
        sinReq={carga.sinReq}
        otros={carga.otros}
        tamano={tamano}
        leyenda={leyenda}
        etiqueta={etiqueta}
        className={className}
      />
    )
  }
  const pctReq = carga.activa + carga.sinReq
  return (
    <div className={cx('grid gap-1', className)}>
      <div className="flex items-center gap-1.5">
        <span className="w-7 shrink-0 text-[10px] font-semibold uppercase text-slate-500">Req</span>
        <MedidorCarga
          activa={carga.activa}
          sinReq={carga.sinReq}
          otros={carga.otros}
          tamano={tamano}
          leyenda={leyenda}
          etiqueta={etiqueta}
          rotulo="Requerimientos"
          pctNivel={carga.total}
          className="min-w-0 flex-1"
        />
        <span className="w-9 shrink-0 text-right text-[10px] tabular-nums text-slate-600">{formatearPct(pctReq)}%</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="w-7 shrink-0 text-[10px] font-semibold uppercase text-slate-500">WO</span>
        <MedidorCarga
          activa={carga.pctWo}
          tamano={tamano}
          etiqueta={etiqueta}
          rotulo="WO de soporte"
          pctNivel={carga.total}
          className="min-w-0 flex-1"
        />
        <span className="w-9 shrink-0 text-right text-[10px] tabular-nums text-slate-600">{formatearPct(carga.pctWo)}%</span>
      </div>
    </div>
  )
}
