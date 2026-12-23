// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import * as XLSX from 'xlsx'
import { useAuth } from '../../context/AuthContext'
import { Aviso, Boton, Chip, TablaScroll } from '../../components/ui'
import { formatoFecha, formatoHoras } from './formatosModal'

export interface WoNoFacturada {
  work_order_id: string
  aplicacion_id: string
  summary: string
  assigned_to: string
  status_wo: string
  end_assignment_task_30: string | null
  horas_aprobadas: number
}

export function filasExcelWoNoFacturadas(datos: WoNoFacturada[]) {
  return datos.map((d, i) => ({
    '#': i + 1,
    'Work Order ID': d.work_order_id,
    'Resumen': d.summary,
    'Asignado a': d.assigned_to,
    'Estado': d.status_wo,
    'Fecha End Assignment Task 30': formatoFecha(d.end_assignment_task_30),
    'Horas aprobadas': d.horas_aprobadas,
  }))
}

interface Props {
  datos: WoNoFacturada[]
  cargando: boolean
  error: string
  ano: number
  mes: number
}

/** WO de Solicitudes Fábrica de un mes que no aparecen como OC SUIN en WO facturadas. */
export default function SeccionWoNoFacturadas({ datos, cargando, error, ano, mes }: Props) {
  const { tienePermiso } = useAuth()
  const puedeExportar = tienePermiso('facturacion.exportar')
  const exportar = () => {
    const libro = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasExcelWoNoFacturadas(datos)), 'WO no facturadas')
    XLSX.writeFile(libro, `wo_no_facturadas_${ano}-${String(mes).padStart(2, '0')}.xlsx`)
  }

  return (
    <section className="mb-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-marca-osc">
            WO no facturadas ({cargando ? '…' : error ? '?' : datos.length})
          </h3>
          <Chip>Solicitudes Fábrica</Chip>
        </div>
        {puedeExportar && !cargando && !error && (
          <Boton tamano="sm" onClick={exportar} disabled={datos.length === 0}>Exportar a Excel</Boton>
        )}
      </div>
      <p className="mb-2 text-xs text-slate-500">
        Work Order ID de Solicitudes Fábrica que no aparecen como OC SUIN en WO facturadas
      </p>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="max-h-72 overflow-y-auto rounded border border-slate-200">
        <TablaScroll plano>
          <table className="tabla">
            <thead>
              <tr>
                <th className="w-10 text-right">#</th>
                <th>Work Order ID</th>
                <th>Resumen</th>
                <th>Asignado a</th>
                <th>Estado</th>
                <th className="text-center">Fecha End Assignment Task 30</th>
                <th className="text-center">Horas aprobadas</th>
              </tr>
            </thead>
            <tbody>
              {cargando ? (
                <tr><td colSpan={7} className="p-3 text-center text-slate-400">Cargando…</td></tr>
              ) : !error && datos.length === 0 ? (
                <tr><td colSpan={7} className="p-3 text-center text-slate-400">Sin registros</td></tr>
              ) : (
                datos.map((d, i) => (
                  <tr key={`${d.work_order_id}-${i}`} className="tabular-nums">
                    <td className="text-right tabular-nums text-slate-500">{i + 1}</td>
                    <td className="font-semibold">{d.work_order_id}</td>
                    <td>{d.summary || '—'}</td>
                    <td>{d.assigned_to || '—'}</td>
                    <td>{d.status_wo || '—'}</td>
                    <td className="text-center">{formatoFecha(d.end_assignment_task_30)}</td>
                    <td className="text-center">{formatoHoras(d.horas_aprobadas)}</td>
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
