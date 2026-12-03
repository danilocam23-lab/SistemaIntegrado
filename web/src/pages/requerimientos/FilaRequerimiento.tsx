// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import type { Dispatch, SetStateAction } from 'react'
import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { Boton, Chip, Icono } from '../../components/ui'
import type { EntregasActasCampo } from '../../constantes'
import { REQUERIMIENTOS_COLUMNAS } from '../../constantes'
import type { Requerimiento } from '../../types'
import type { crearRenderCelda } from './CeldaEditable'
import { calcularDiasTranscurridos, normalizarAns } from './utilidades'
import { CORE_COLUMNAS } from './tipos'

interface FilaRequerimientoProps {
  req: Requerimiento
  isExpanded: boolean
  hasEst: boolean
  isLoadingEstimacion: boolean
  toggleExpandReq: (reqId: string) => Promise<void>
  columnasActivas: Set<string>
  columnasExtra: EntregasActasCampo[]
  columnasOrdenadas?: EntregasActasCampo[]
  renderCelda: ReturnType<typeof crearRenderCelda>
  squadPorId: Map<string, string>
  nombrePersona: (id: string | null) => string
  CAMPO_ACCESOR_REQ: Record<string, (r: Requerimiento) => string | number>
  expandedEntregas: Set<string>
  setExpandedEntregas: Dispatch<SetStateAction<Set<string>>>
  uploadingId: string | null
  puedeGestionarEstimaciones: boolean
  handleUploadClick: (reqId: string) => void
  openEstimationModal: (reqId: string) => Promise<void>
  puedeEditar: boolean
  puedeEliminar: boolean
  eliminar: (req: Requerimiento) => Promise<void>
}

/** Conserva los editores especializados de las columnas históricas y los accesores
 * de las adicionales, pero los intercala según un orden común con la cabecera.
 * No memoizar ni cambiar la key de la fila durante una edición (guardado en onBlur). */
export function FilaRequerimiento({
  req, isExpanded, hasEst, isLoadingEstimacion, toggleExpandReq,
  columnasActivas, columnasOrdenadas = REQUERIMIENTOS_COLUMNAS.filter((columna) => columnasActivas.has(columna.key)),
  renderCelda, squadPorId, nombrePersona, CAMPO_ACCESOR_REQ,
  expandedEntregas, setExpandedEntregas,
  uploadingId, puedeGestionarEstimaciones, handleUploadClick, openEstimationModal,
  puedeEditar, puedeEliminar, eliminar,
}: FilaRequerimientoProps) {
  return (
    <tr className={`border-t ${isExpanded ? 'bg-cyan-50/30' : ''}`}>
      <td className="p-2 text-center">
        {hasEst ? (
          <button onClick={() => { void toggleExpandReq(req.id) }} className="p-0.5 text-slate-400 hover:text-cyan-600">
            {isLoadingEstimacion ? (
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-transparent border-t-cyan-500" />
            ) : (
              <Icono nombre="chevron-derecha" className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
            )}
          </button>
        ) : null}
      </td>
      {columnasOrdenadas.map((columna) => (
      <Fragment key={columna.key}>
      {columna.key === 'codigoReq' && (
      <td className="p-2 font-mono">
        <Link to={`/requerimientos/${req.id}`} className="enlace-accion">
          {req.codigo_req}
        </Link>
      </td>
      )}
      {columna.key === 'sc' && (
      <td className="p-2">{renderCelda(req, 'codigo_sc', req.solicitud?.codigo_sc ?? '')}</td>
      )}
      {columna.key === 'squad' && (
      <td className="p-2 text-xs text-slate-600">
        {req.solicitud?.squad_id ? (squadPorId.get(String(req.solicitud.squad_id)) ?? String(req.solicitud.squad_id)) : '—'}
      </td>
      )}
      {columna.key === 'nombreActa' && (
      <td className="p-2">{renderCelda(req, 'nombre', req.nombre ?? '')}</td>
      )}
      {columna.key === 'aplicacionEpm' && (
      <td className="p-2 text-xs text-slate-600">
        {req.nombre ? req.nombre.split('-')[0].trim() : '—'}
      </td>
      )}
      {columna.key === 'estado' && (
      <td className="p-2">{renderCelda(req, 'estado', req.estado, 'select')}</td>
      )}
      {columna.key === 'ansEstimacion' && (
      <td className="p-2 text-center">
        {(() => {
          const v = (req.ans_acta ?? '').trim().toUpperCase().replace(/[_-]+/g, ' ')
          if (!v) return <span className="text-slate-400">—</span>
          const tono = v === 'CUMPLE' ? 'exito' : v === 'NO CUMPLE' ? 'error' : 'neutro'
          return <Chip tono={tono}>{normalizarAns(req.ans_acta)}</Chip>
        })()}
      </td>
      )}
      {columna.key === 'ltHitss' && (
      <td className="p-2">{renderCelda(req, 'lt_hitss_id', nombrePersona(req.solicitud?.lt_hitss_id ?? null), 'select-persona', 'LT_HITSS')}</td>
      )}
      {columna.key === 'scrum' && (
      <td className="p-2">{renderCelda(req, 'scrum_id', nombrePersona(req.solicitud?.scrum_id ?? null), 'select-persona', 'SCRUM')}</td>
      )}
      {columna.key === 'horasIniciales' && (
      <td className="p-2 text-right">{renderCelda(req, 'horas_estimadas_inicialmente', req.horas_estimadas_inicialmente != null ? String(req.horas_estimadas_inicialmente) : '', 'number')}</td>
      )}
      {columna.key === 'horas' && (
      <td className="p-2 text-right">{renderCelda(req, 'total_horas_estimadas', req.total_horas_estimadas != null ? String(req.total_horas_estimadas) : '', 'number')}</td>
      )}
      {columna.key === 'fechaSolicitud' && (
      <td className="p-2 text-center text-xs">
        {req.fecha_solicitud_acta
          ? req.fecha_solicitud_acta.slice(0, 10)
          : <span className="text-slate-400">—</span>}
      </td>
      )}
      {columna.key === 'fechaLimite' && (
      <td className="p-2 text-center text-xs">
        {req.fecha_limite
          ? req.fecha_limite.slice(0, 10)
          : <span className="text-slate-400">—</span>}
      </td>
      )}
      {columna.key === 'fechaReal' && (
      <td className="p-2 text-center text-xs">
        {req.fecha_real_entrega_estimacion
          ? req.fecha_real_entrega_estimacion.slice(0, 10)
          : <span className="text-slate-400">—</span>}
      </td>
      )}
      {columna.key === 'diasTranscurridos' && (
      <td className="p-2 text-right">
        {(() => {
          const result = calcularDiasTranscurridos(req.fecha_limite, req.fecha_real_entrega_estimacion)
          if (!result) return '—'
          const color = result.esNegativo ? 'text-red-600 font-semibold' : 'text-emerald-600'
          return (
            <span className={color}>
              {result.esNegativo ? '-' : '+'}{result.dias}
            </span>
          )
        })()}
      </td>
      )}
      {columna.key === 'entregasCount' && (
      <td className="p-2 text-center">
        {(req.entregas?.length ?? 0) > 0 ? (
          <Boton
            variante="exito"
            tamano="sm"
            onClick={() => setExpandedEntregas(prev => {
              const next = new Set(prev)
              next.has(req.id) ? next.delete(req.id) : next.add(req.id)
              return next
            })}
            title="Ver entregas"
          >
            {req.entregas.length}
            <Icono nombre="chevron-derecha" className={`h-3 w-3 transition-transform ${expandedEntregas.has(req.id) ? 'rotate-90' : ''}`} />
          </Boton>
        ) : (
          <span className="text-slate-400">0</span>
        )}
      </td>
      )}
      {!CORE_COLUMNAS.includes(columna.key) && (
        <td className="p-2 text-xs text-slate-600 whitespace-nowrap">
          {(() => {
            const valor = CAMPO_ACCESOR_REQ[columna.key]?.(req)
            return valor != null && valor !== '' ? valor : <span className="text-slate-400">—</span>
          })()}
        </td>
      )}
      </Fragment>
      ))}
      <td className="p-2 text-center">
        {hasEst ? (
          <button onClick={() => { void openEstimationModal(req.id) }} title="Ver estimación"
            className="rounded p-0.5 text-cyan-600 hover:text-cyan-800">
            <Icono nombre="estimacion" className="h-5 w-5" />
          </button>
        ) : uploadingId === req.id ? (
          <div className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-transparent border-t-amber-500" />
        ) : puedeGestionarEstimaciones ? (
          <button onClick={() => handleUploadClick(req.id)} title="Cargar estimación (Excel)"
            className="rounded p-0.5 text-slate-400 hover:text-cyan-600">
            <Icono nombre="documento" className="h-5 w-5" />
          </button>
        ) : (
          <span className="text-slate-300">—</span>
        )}
      </td>
      <td className="p-2 text-center whitespace-nowrap">
        {(puedeEditar || puedeEliminar) && (
          <>
            {puedeEditar && (
              <Link to={`/requerimientos/${req.id}`} className="enlace-accion text-xs mr-2">
                Editar
              </Link>
            )}
            {puedeEliminar && (
              <button onClick={() => { void eliminar(req) }} className="enlace-accion enlace-accion-peligro text-xs">
                Eliminar
              </button>
            )}
          </>
        )}
      </td>
    </tr>
  )
}
