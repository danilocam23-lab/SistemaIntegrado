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

interface Props {
  fila: FilaEntregaMesWo
  onCerrar: () => void
}

/** OC SUIN de un mes que no aparecen como Work Order ID en Solicitudes Fábrica. */
export default function ModalOcNoEncontradas({ fila, onCerrar }: Props) {
  const { ano, mes, nombreMes } = fila
  const { datos, error, cargando } = useLista<OcNoEncontrada>(
    `/facturacion/entregas-mes-wo/${ano}/${mes}/no-encontradas`,
  )

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar() }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [onCerrar])

  const exportar = () => {
    const filas = datos.map((d, i) => ({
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
    const libro = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas), 'OC SUIN no encontradas')
    XLSX.writeFile(libro, `oc_suin_no_encontradas_${ano}-${String(mes).padStart(2, '0')}.xlsx`)
  }

  return (
    <Modal abierto titulo={`OC SUIN no encontradas — ${nombreMes} ${ano}`} onCerrar={onCerrar} ancho="xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-slate-500">
            OC SUIN de WO facturadas que no aparecen como Work Order ID en Solicitudes Fábrica
          </p>
          {!error && (
            <Chip>Total: {cargando ? '…' : `${datos.length} OC SUIN sin WO`}</Chip>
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
    </Modal>
  )
}
