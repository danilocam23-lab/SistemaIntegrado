// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Selector } from '../../components/ui'
import type { Persona } from '../../types'
import { CLASE_BORDE_NIVEL, ETIQUETA_NIVEL, formatearPct, nivelCarga, textoHorasCarga } from './carga'
import type { CargaPersona } from './carga'
import { MedidorCargaDoble } from './MedidorCargaDoble'
import type { OrdenPersonas } from './tipos'

interface Props {
  filas: { persona: Persona; carga: CargaPersona }[]
  orden: OrdenPersonas
  onOrden: (orden: OrdenPersonas) => void
  onIrAPersona: (personaId: string) => void
}

/**
 * Mapa de carga del equipo: una celda por persona con su % y el color del
 * umbral (>100 sobrecarga · 90–100 alta · 70–89 normal · <70 holgura). Un clic
 * lleva a la tarjeta de la persona.
 */
export function MapaCarga({ filas, orden, onOrden, onIrAPersona }: Props) {
  if (filas.length === 0) return null
  return (
    <details open className="tarjeta tarjeta-pad mb-4">
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-semibold text-slate-700">
        <span>Mapa de carga del equipo</span>
      </summary>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
        <p className="text-xs text-slate-500">
          Un clic lleva a la persona; el % es la carga total (requerimientos + WO) y las horas están en el detalle al pasar el cursor. Umbrales: &gt;100% sobrecarga · 90–100% alta · 70–89% normal · &lt;70% holgura.
        </p>
        <Selector
          etiqueta="Ordenar"
          compacto
          value={orden}
          onChange={(e) => onOrden(e.target.value === 'nombre' ? 'nombre' : 'carga')}
        >
          <option value="carga">Mayor carga primero</option>
          <option value="nombre">Nombre</option>
        </Selector>
      </div>
      <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-1.5">
        {filas.map(({ persona, carga }) => {
          const nivel = nivelCarga(carga.total)
          return (
            <li key={persona.id}>
              <button
                type="button"
                onClick={() => onIrAPersona(persona.id)}
                aria-label={`${persona.nombre}: ${formatearPct(carga.total)}%${carga.servidor ? ` (requerimientos ${formatearPct(carga.activa + carga.sinReq)}%, WO ${formatearPct(carga.pctWo)}%)` : ''}, ${ETIQUETA_NIVEL[nivel]}`}
                title={textoHorasCarga(carga)}
                className={`grid w-full gap-1 rounded-lg border border-l-[3px] border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs hover:bg-slate-50 ${CLASE_BORDE_NIVEL[nivel]}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-slate-700">{persona.nombre}</span>
                  <b className="tabular-nums text-slate-900">{formatearPct(carga.total)}%</b>
                </span>
                {carga.servidor && <MedidorCargaDoble carga={carga} tamano="sm" />}
              </button>
            </li>
          )
        })}
      </ul>
    </details>
  )
}
