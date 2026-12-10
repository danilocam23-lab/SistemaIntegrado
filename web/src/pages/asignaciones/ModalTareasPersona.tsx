// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Aviso, TablaScroll } from '../../components/ui'
import Modal from '../../components/Modal'
import { formatearHorasAprox } from './carga'
import { useTareasPorPersona } from './useTareasPorPersona'
import type { ConsultaTareas } from './useTareasPorPersona'

export interface SolicitudModalTareas extends ConsultaTareas {
  /** Nombre de la persona (título del modal). */
  nombre: string
  /** Mes legible, p. ej. «Noviembre 2026». */
  mesNombre: string
  /** Feature / requerimiento (solo si se abre desde la sub-tabla). */
  detalle?: string
}

/**
 * Detalle de las tareas de Azure DevOps de una persona en el mes (todas, o las de una Feature /
 * sin Feature). La suma de «Completadas» cuadra con las horas de la fila desde la que se abrió.
 */
export default function ModalTareasPersona({
  solicitud, onCerrar,
}: {
  solicitud: SolicitudModalTareas | null
  onCerrar: () => void
}) {
  const { tareas, cargando, error } = useTareasPorPersona(solicitud)
  const total = tareas.reduce((s, t) => s + (t.completed_work || 0), 0)
  return (
    <Modal
      abierto={solicitud !== null}
      onCerrar={onCerrar}
      ancho="completo"
      titulo={solicitud ? `Tareas de ${solicitud.nombre} · ${solicitud.mesNombre}` : ''}
      subtitulo={solicitud?.detalle}
    >
      {cargando ? (
        <div role="status"><Aviso>Cargando tareas de Azure DevOps…</Aviso></div>
      ) : error ? (
        <div role="alert"><Aviso tono="error">{error}.</Aviso></div>
      ) : tareas.length === 0 ? (
        <div role="status"><Aviso>No hay tareas con horas en este mes.</Aviso></div>
      ) : (
        <TablaScroll>
          <table className="tabla">
            <thead>
              <tr>
                <th>ID</th>
                <th>Título</th>
                <th>Tipo</th>
                <th>Estado</th>
                <th>Fecha fin</th>
                <th className="text-right">Estimadas</th>
                <th className="text-right">Completadas</th>
                <th className="text-right">Restantes</th>
              </tr>
            </thead>
            <tbody>
              {tareas.map((t) => (
                <tr key={t.azdo_id}>
                  <td>
                    {t.url ? (
                      <a
                        data-analytics-id="dashboard_desarrolladores.abrir_tarea_azure"
                        href={t.url} target="_blank" rel="noopener noreferrer" className="enlace-accion"
                      >
                        {t.azdo_id}
                      </a>
                    ) : t.azdo_id}
                  </td>
                  <td>{t.titulo || '—'}</td>
                  <td>{t.tipo || '—'}</td>
                  <td>{t.estado || '—'}</td>
                  <td>
                    {t.fecha_fin ? t.fecha_fin.slice(0, 10) : t.fecha_inicio ? (
                      <span className="text-slate-400" title="Sin fecha fin: se usa la de inicio">
                        {t.fecha_inicio.slice(0, 10)}
                      </span>
                    ) : '—'}
                  </td>
                  <td className="text-right">{formatearHorasAprox(t.original_estimate || 0)}</td>
                  <td className="text-right">{formatearHorasAprox(t.completed_work || 0)}</td>
                  <td className="text-right">{formatearHorasAprox(t.remaining_work || 0)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={6}>Total · {tareas.length} tarea{tareas.length === 1 ? '' : 's'}</td>
                <td className="text-right">{formatearHorasAprox(total)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </TablaScroll>
      )}
    </Modal>
  )
}
