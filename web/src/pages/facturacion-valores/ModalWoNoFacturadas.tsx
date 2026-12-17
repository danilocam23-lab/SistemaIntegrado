// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect } from 'react'
import * as XLSX from 'xlsx'
import { useLista } from '../../api/hooks'
import Modal from '../../components/Modal'
import { Aviso, Boton, Chip, TablaScroll } from '../../components/ui'
import CuadreDiferencia from './CuadreDiferencia'
import type { FilaEntregaMesWo } from './entregasMesWo'
import { UMBRAL_EXPORTAR, formatoFecha, formatoHoras } from './formatosModal'

export interface WoNoFacturada {
  work_order_id: string
  aplicacion_id: string
  summary: string
  assigned_to: string
  status_wo: string
  fecha_fin_real: string | null
  horas_reales: number
}

interface Props {
  fila: FilaEntregaMesWo
  onCerrar: () => void
}

/** WO de Solicitudes Fábrica de un mes que no aparecen como OC SUIN en WO facturadas. */
export default function ModalWoNoFacturadas({ fila, onCerrar }: Props) {
  const { ano, mes, nombreMes } = fila
  const { datos, error, cargando } = useLista<WoNoFacturada>(
    `/facturacion/entregas-mes-wo/${ano}/${mes}/wo-no-facturadas`,
  )

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar() }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [onCerrar])

  const exportar = () => {
    const filas = datos.map((d, i) => ({
      '#': i + 1,
      'Work Order ID': d.work_order_id,
      'Resumen': d.summary,
      'Asignado a': d.assigned_to,
      'Estado': d.status_wo,
      'Fecha fin real': formatoFecha(d.fecha_fin_real),
      'Horas reales': d.horas_reales,
    }))
    const libro = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas), 'WO no facturadas')
    XLSX.writeFile(libro, `wo_no_facturadas_${ano}-${String(mes).padStart(2, '0')}.xlsx`)
  }

  return (
    <Modal abierto titulo={`WO no facturadas — ${nombreMes} ${ano}`} onCerrar={onCerrar} ancho="xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-slate-500">
            Work Order ID de Solicitudes Fábrica que no aparecen como OC SUIN en WO facturadas
          </p>
          {!error && (
            <Chip>Total: {cargando ? '…' : `${datos.length} WO no facturadas`}</Chip>
          )}
        </div>
        {!cargando && !error && datos.length > UMBRAL_EXPORTAR && (
          <Boton tamano="sm" onClick={exportar}>Exportar a Excel</Boton>
        )}
      </div>
      {!error && <CuadreDiferencia fila={fila} />}
      {error && <Aviso tono="error">{error}</Aviso>}
      <TablaScroll plano>
        <table className="tabla">
          <thead>
            <tr>
              <th className="w-10 text-right">#</th>
              <th>Work Order ID</th>
              <th>Resumen</th>
              <th>Asignado a</th>
              <th>Estado</th>
              <th className="text-center">Fecha fin real</th>
              <th className="text-center">Horas reales</th>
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
                  <td className="text-center">{formatoFecha(d.fecha_fin_real)}</td>
                  <td className="text-center">{formatoHoras(d.horas_reales)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TablaScroll>
    </Modal>
  )
}
