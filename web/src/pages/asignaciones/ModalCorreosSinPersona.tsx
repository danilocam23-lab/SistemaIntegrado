// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useState } from 'react'
import { TablaScroll } from '../../components/ui'
import Modal from '../../components/Modal'
import { formatearHorasAprox } from './carga'
import type { CorreosSinPersona } from './calculoDesarrolladores'
import ModalTareasPersona from './ModalTareasPersona'
import type { SolicitudModalTareas } from './ModalTareasPersona'

/**
 * Correos de Azure DevOps con horas en el mes que no corresponden a ninguna persona de la
 * aplicación activa. El número de tareas abre el detalle (`ModalTareasPersona`) cuando hay correo.
 */
export default function ModalCorreosSinPersona({
  abierto, onCerrar, datos, mes, mesNombre,
}: {
  abierto: boolean
  onCerrar: () => void
  datos: CorreosSinPersona
  mes: string
  mesNombre: string
}) {
  const [solicitud, setSolicitud] = useState<SolicitudModalTareas | null>(null)
  const totalItems = datos.detalle.reduce((s, d) => s + d.items, 0)
  return (
    <>
      <Modal
        abierto={abierto}
        onCerrar={onCerrar}
        ancho="xl"
        titulo={`Correos de Azure sin persona · ${mesNombre}`}
        subtitulo="Tareas con horas en el mes cuyo correo no coincide con ninguna persona de la aplicación activa"
      >
        <TablaScroll>
          <table className="tabla">
            <thead>
              <tr>
                <th>Correo</th>
                <th className="text-right">Tareas</th>
                <th className="text-right">Horas Azure del mes</th>
              </tr>
            </thead>
            <tbody>
              {datos.detalle.map((d) => (
                <tr key={d.email || 'sin-correo'}>
                  <td>{d.email || 'Sin correo / sin asignar'}</td>
                  <td className="text-right">
                    {d.email && d.items > 0 ? (
                      <button
                        type="button" className="enlace-accion"
                        data-analytics-id="dashboard_desarrolladores.ver_tareas_correo"
                        aria-label={`Ver detalle de ${d.items} tarea${d.items === 1 ? '' : 's'} de ${d.email}`}
                        onClick={() => setSolicitud({ mes, email: d.email, nombre: d.email, mesNombre })}
                      >
                        {d.items}
                      </button>
                    ) : d.items}
                  </td>
                  <td className="text-right">{formatearHorasAprox(d.horas)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td>Total · {datos.correos} correo{datos.correos === 1 ? '' : 's'}</td>
                <td className="text-right">{totalItems}</td>
                <td className="text-right">{formatearHorasAprox(datos.horas)}</td>
              </tr>
            </tfoot>
          </table>
        </TablaScroll>
      </Modal>
      <ModalTareasPersona solicitud={solicitud} onCerrar={() => setSolicitud(null)} />
    </>
  )
}
