// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import * as XLSX from 'xlsx'
import { useAuth } from '../../context/AuthContext'
import { Aviso, Boton, Chip, TablaScroll } from '../../components/ui'
import { formatoFecha, formatoHoras } from './formatosModal'

export interface OcNoEncontrada {
  oc_suin: string
  fecha_operacion: string | null
  aplicacion: string
  area: string
  pantalla: string
  tipo_requerimiento: string
  horas_aprobadas: number
  filas: number
}

export function filasExcelOcSinWo(datos: OcNoEncontrada[]) {
  return datos.map((d, i) => ({
    '#': i + 1,
    'OC SUIN': d.oc_suin,
    'Fecha de operación': formatoFecha(d.fecha_operacion),
    'Aplicación': d.aplicacion,
    'Área': d.area,
    'Pantalla': d.pantalla,
    'Tipo requerimiento': d.tipo_requerimiento,
    'Horas aprobadas': d.horas_aprobadas,
    'Filas': d.filas,
  }))
}

interface Props {
  datos: OcNoEncontrada[]
  cargando: boolean
  error: string
  ano: number
  mes: number
}

/** OC SUIN de un mes que no aparecen como Work Order ID en Solicitudes Fábrica. */
export default function SeccionOcSinWo({ datos, cargando, error, ano, mes }: Props) {
  const { tienePermiso } = useAuth()
  const puedeExportar = tienePermiso('facturacion.exportar')
  const exportar = () => {
    const libro = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasExcelOcSinWo(datos)), 'OC SUIN sin WO')
    XLSX.writeFile(libro, `oc_suin_sin_wo_${ano}-${String(mes).padStart(2, '0')}.xlsx`)
  }

  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-marca-osc">
            OC SUIN sin WO ({cargando ? '…' : error ? '?' : datos.length})
          </h3>
          <Chip>WO facturadas</Chip>
        </div>
        {puedeExportar && !cargando && !error && (
          <Boton tamano="sm" onClick={exportar} disabled={datos.length === 0}>Exportar a Excel</Boton>
        )}
      </div>
      <p className="mb-2 text-xs text-slate-500">
        OC SUIN de WO facturadas que no aparecen como Work Order ID en Solicitudes Fábrica
      </p>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="max-h-72 overflow-y-auto rounded border border-slate-200">
        <TablaScroll plano>
          <table className="tabla">
            <thead>
              <tr>
                <th className="w-10 text-right">#</th>
                <th>OC SUIN</th>
                <th className="text-center">Fecha de operación</th>
                <th>Aplicación</th>
                <th>Área</th>
                <th>Pantalla</th>
                <th>Tipo requerimiento</th>
                <th className="text-center">Horas aprobadas</th>
                <th className="text-center">Filas</th>
              </tr>
            </thead>
            <tbody>
              {cargando ? (
                <tr><td colSpan={9} className="p-3 text-center text-slate-400">Cargando…</td></tr>
              ) : !error && datos.length === 0 ? (
                <tr><td colSpan={9} className="p-3 text-center text-slate-400">Sin registros</td></tr>
              ) : (
                datos.map((d, i) => (
                  <tr key={`${d.oc_suin}-${i}`} className="tabular-nums">
                    <td className="text-right tabular-nums text-slate-500">{i + 1}</td>
                    <td className="font-semibold">{d.oc_suin}</td>
                    <td className="text-center">{formatoFecha(d.fecha_operacion)}</td>
                    <td>{d.aplicacion || '—'}</td>
                    <td>{d.area || '—'}</td>
                    <td>{d.pantalla || '—'}</td>
                    <td>{d.tipo_requerimiento || '—'}</td>
                    <td className="text-center">{formatoHoras(d.horas_aprobadas)}</td>
                    <td className="text-center">{d.filas > 1 ? d.filas : ''}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TablaScroll>
      </div>
    </section>
  )
}
