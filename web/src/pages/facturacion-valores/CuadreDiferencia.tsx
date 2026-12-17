// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Kpi } from '../../components/ui'
import type { EntregaMesWo } from './entregasMesWo'

/** Resumen visual que explica la Diferencia (OC SUIN − WO) de un mes: D = Y − X. */
export default function CuadreDiferencia({ fila }: { fila: EntregaMesWo }) {
  const diferencia = fila.cantidad_oc_suin - fila.cantidad_wo
  const y = fila.cantidad_no_encontradas
  const x = fila.cantidad_wo_no_facturadas
  return (
    <div className="mb-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <Kpi rotulo="OC SUIN del mes" valor={fila.cantidad_oc_suin} />
        <Kpi rotulo="WO del mes" valor={fila.cantidad_wo} />
        <Kpi rotulo="OC SUIN sin WO (Y)" valor={y} />
        <Kpi rotulo="WO no facturadas (X)" valor={x} />
        <Kpi
          rotulo="Diferencia (D)"
          valor={diferencia}
          nota={`D = Y − X: ${diferencia} = ${y} − ${x}`}
          acento={diferencia === 0 ? undefined : '#d97706'}
        />
      </div>
      <p className="mt-2 text-xs text-slate-500">
        La diferencia es una resta de conteos (OC SUIN − WO): las OC SUIN sin WO compensan parte de las WO no facturadas.
      </p>
    </div>
  )
}
