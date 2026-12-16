// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useState } from 'react'
import { BarraFiltros, EncabezadoPagina, Icono } from '../components/ui'

export type ModoWOFacturadas = 'completo' | 'por_mes'

export default function SoporteWOFacturadas() {
  // Pendiente: cuando haya acciones de edición, usar tienePermiso('soporte.wo_facturadas.editar') de useAuth().
  const [modo, setModo] = useState<ModoWOFacturadas>('completo')

  return (
    <div>
      <EncabezadoPagina
        icono={<Icono nombre="facturacion" />}
        titulo="WO facturadas"
      />
      <BarraFiltros>
        <fieldset className="flex items-center gap-4 text-sm text-slate-700">
          <legend className="sr-only">Modo de visualización</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="modo-wo-facturadas"
              checked={modo === 'completo'}
              onChange={() => setModo('completo')}
            />
            <span>Completo</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="modo-wo-facturadas"
              checked={modo === 'por_mes'}
              onChange={() => setModo('por_mes')}
            />
            <span>Por mes</span>
          </label>
        </fieldset>
      </BarraFiltros>
    </div>
  )
}
