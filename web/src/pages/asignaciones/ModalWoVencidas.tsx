// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Link } from 'react-router-dom'
import { Aviso, TablaScroll } from '../../components/ui'
import Modal from '../../components/Modal'
import { formatearHorasAprox } from './carga'
import type { WoCargaEquipo } from './tipos'

export interface SolicitudModalWoVencidas {
  /** Nombre de la persona (título del modal). */
  nombre: string
  /** WO vencidas a hoy de la persona (las mismas que cuenta `wo_vencidas`). */
  wo: WoCargaEquipo[]
}

const fecha = (valor: string | null | undefined) => (valor ? valor.slice(0, 10) : '—')

/**
 * Detalle de las WO vencidas de una persona. Son vencidas a hoy (no del mes): el número de
 * la celda desde la que se abre es la cantidad de filas de esta tabla.
 */
export default function ModalWoVencidas({
  solicitud, onCerrar,
}: {
  solicitud: SolicitudModalWoVencidas | null
  onCerrar: () => void
}) {
  const wo = (solicitud?.wo ?? []).slice().sort((a, b) => b.dias_vencida - a.dias_vencida)
  return (
    <Modal
      abierto={solicitud !== null}
      onCerrar={onCerrar}
      ancho="completo"
      titulo={solicitud ? `WO vencidas de ${solicitud.nombre}` : ''}
    >
      {wo.length === 0 ? (
        <div role="status"><Aviso>No hay WO vencidas.</Aviso></div>
      ) : (
        <TablaScroll>
          <table className="tabla">
            <thead>
              <tr>
                <th>WO</th>
                <th>Estado</th>
                <th>Inicio programado</th>
                <th>Fin programado</th>
                <th className="text-right">Días vencida</th>
                <th className="text-right">Horas aprobadas</th>
                <th className="text-right">Horas estimadas</th>
                <th className="text-right">Horas reales</th>
              </tr>
            </thead>
            <tbody>
              {wo.map((w) => (
                <tr key={w.id}>
                  <td className="font-mono font-medium">
                    {w.wo_id ? (
                      <Link to={`/soporte/solicitudes-fabrica?wo=${encodeURIComponent(w.wo_id)}`} className="enlace-accion">
                        {w.wo_id}
                      </Link>
                    ) : '—'}
                  </td>
                  <td>{w.status || '—'}</td>
                  <td>{fecha(w.fecha_programada_inicio)}</td>
                  <td>{fecha(w.fecha_programada_fin)}</td>
                  <td className="text-right tabular-nums">{w.dias_vencida}</td>
                  <td className="text-right tabular-nums">{formatearHorasAprox(w.horas_aprobadas)}</td>
                  <td className="text-right tabular-nums">{formatearHorasAprox(w.horas_estimadas)}</td>
                  <td className="text-right tabular-nums">{formatearHorasAprox(w.horas_reales)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={8}>Total · {wo.length} WO</td>
              </tr>
            </tfoot>
          </table>
        </TablaScroll>
      )}
    </Modal>
  )
}
