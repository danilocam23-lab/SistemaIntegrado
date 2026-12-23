// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useMemo, useState } from 'react'
import Modal from '../../components/Modal'
import { Chip, Selector, TablaScroll } from '../../components/ui'
import { horasAprobadasRegistro } from '../dashboard-backlog/utilidades'
import { pasaFecha } from './filtrosFechas'
import type { FiltroTemporal, RegistroSoporte } from './filtrosFechas'

interface Props {
  abierto: boolean
  onCerrar: () => void
  registros: RegistroSoporte[]
  filtro: FiltroTemporal
}

interface FilaWo {
  wo: string
  mes: string
  fecha: string
  squad: string
  lider: string
  asignado: string
  estado: string
  horas: number
}

const formato = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Un registro por Work Order ID distinto (la fuente trae una fila por tarea con las mismas horas). */
function construirFilas(registros: RegistroSoporte[], filtro: FiltroTemporal): FilaWo[] {
  const vistos = new Map<string, FilaWo>()
  for (const r of registros) {
    if (!pasaFecha(r.End_Assignment_Task_30, filtro) || !r.Work_Order_ID || vistos.has(r.Work_Order_ID)) continue
    vistos.set(r.Work_Order_ID, {
      wo: r.Work_Order_ID,
      mes: r.End_Assignment_Task_30!.slice(0, 7),
      fecha: r.End_Assignment_Task_30!.slice(0, 10),
      squad: r.squad ?? '',
      lider: r.lider ?? '',
      asignado: r.Assigned_To ?? '',
      estado: r.Status_WO ?? '',
      horas: horasAprobadasRegistro(r),
    })
  }
  return Array.from(vistos.values()).sort((a, b) => a.mes.localeCompare(b.mes) || a.fecha.localeCompare(b.fecha) || a.wo.localeCompare(b.wo))
}

/** Listado de Work Orders del mismo universo que la gráfica "Work Orders por mes". */
export function ModalDetalleWorkOrders({ abierto, onCerrar, registros, filtro }: Props) {
  const [mes, setMes] = useState('')

  useEffect(() => {
    if (abierto) setMes('')
  }, [abierto])

  const filas = useMemo(() => construirFilas(registros, filtro), [registros, filtro])
  const meses = useMemo(() => Array.from(new Set(filas.map((f) => f.mes))), [filas])
  const visibles = useMemo(() => (mes ? filas.filter((f) => f.mes === mes) : filas), [filas, mes])
  const totalHoras = useMemo(() => visibles.reduce((s, f) => s + f.horas, 0), [visibles])

  return (
    <Modal abierto={abierto} onCerrar={onCerrar} ancho="completo" titulo="Work Orders por mes" subtitulo="Una fila por Work Order ID, con el filtro de fecha actual">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Chip tono="marca">Work Orders: {visibles.length}</Chip>
        <Chip tono="neutro">Horas aprobadas: {formato.format(totalHoras)}</Chip>
        <Selector compacto aria-label="Filtrar por mes" value={mes} onChange={(e) => setMes(e.target.value)}>
          <option value="">Todos los meses</option>
          {meses.map((m) => <option key={m} value={m}>{m}</option>)}
        </Selector>
      </div>
      {visibles.length === 0 ? (
        <p className="p-6 text-center text-sm text-slate-400">Sin Work Orders en el período.</p>
      ) : (
        <TablaScroll>
          <table className="tabla">
            <thead>
              <tr>
                <th>Mes</th>
                <th>Work Order ID</th>
                <th>Fecha fin Task 30</th>
                <th>Squad</th>
                <th>Líder</th>
                <th>Asignado a</th>
                <th>Estado</th>
                <th className="text-right">Horas aprobadas</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((f) => (
                <tr key={f.wo}>
                  <td className="whitespace-nowrap">{f.mes}</td>
                  <td className="whitespace-nowrap font-medium">{f.wo}</td>
                  <td className="whitespace-nowrap">{f.fecha}</td>
                  <td>{f.squad || '—'}</td>
                  <td>{f.lider || '—'}</td>
                  <td>{f.asignado || '—'}</td>
                  <td>{f.estado || '—'}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">{formato.format(f.horas)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TablaScroll>
      )}
    </Modal>
  )
}
