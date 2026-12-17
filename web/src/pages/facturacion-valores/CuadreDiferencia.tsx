// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import type { EntregaMesWo } from './entregasMesWo'

/** Línea de cuadre que explica la Diferencia (OC SUIN − WO) de un mes en los modales de detalle. */
export default function CuadreDiferencia({ fila }: { fila: EntregaMesWo }) {
  const diferencia = fila.cantidad_oc_suin - fila.cantidad_wo
  return (
    <div className="mb-3 text-xs text-slate-600">
      <p className="tabular-nums">
        OC SUIN del mes: <strong>{fila.cantidad_oc_suin}</strong> · WO del mes: <strong>{fila.cantidad_wo}</strong> ·
        Diferencia: {fila.cantidad_oc_suin} − {fila.cantidad_wo} = <strong>{diferencia}</strong> ·
        WO no facturadas: <strong>{fila.cantidad_wo_no_facturadas}</strong> ·
        OC SUIN sin WO: <strong>{fila.cantidad_no_encontradas}</strong>
        {' '}({diferencia} = {fila.cantidad_no_encontradas} − {fila.cantidad_wo_no_facturadas})
      </p>
      <p className="mt-1 text-slate-500">
        La diferencia es una resta de conteos: las OC SUIN sin WO compensan parte de las WO no facturadas.
      </p>
    </div>
  )
}
