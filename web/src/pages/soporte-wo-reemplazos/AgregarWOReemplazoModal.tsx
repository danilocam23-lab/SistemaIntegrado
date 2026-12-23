// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useState } from 'react'
import client from '../../api/client'
import { mensajeError } from '../../api/hooks'
import Modal from '../../components/Modal'
import { Aviso, AreaTexto, Boton, Campo, Chip } from '../../components/ui'
import { fechaDMA, formatearHoras } from './tipos'
import type { ResultadoBusquedaWO } from './tipos'

interface Props {
  abierto: boolean
  onCerrar: () => void
  onGuardado: () => void
}

export default function AgregarWOReemplazoModal({ abierto, onCerrar, onGuardado }: Props) {
  const [texto, setTexto] = useState('')
  const [resultados, setResultados] = useState<ResultadoBusquedaWO[]>([])
  const [buscando, setBuscando] = useState(false)
  const [errorBusqueda, setErrorBusqueda] = useState('')
  const [elegida, setElegida] = useState<ResultadoBusquedaWO | null>(null)
  const [observacion, setObservacion] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  // Reinicia el formulario cada vez que se abre.
  useEffect(() => {
    if (abierto) {
      setTexto('')
      setResultados([])
      setErrorBusqueda('')
      setElegida(null)
      setObservacion('')
      setError('')
    }
  }, [abierto])

  // Búsqueda con debounce de 300 ms a partir de 3 caracteres.
  useEffect(() => {
    if (!abierto || elegida) return
    const consulta = texto.trim()
    if (consulta.length < 3) {
      setResultados([])
      setErrorBusqueda('')
      return
    }
    let vigente = true
    const temporizador = setTimeout(() => {
      setBuscando(true)
      setErrorBusqueda('')
      client
        .get<ResultadoBusquedaWO[]>('/soporte/wo-reemplazos/buscar-wo', { params: { wo: consulta } })
        .then(({ data }) => {
          if (vigente) setResultados(data)
        })
        .catch((err) => {
          if (vigente) setErrorBusqueda(mensajeError(err))
        })
        .finally(() => {
          if (vigente) setBuscando(false)
        })
    }, 300)
    return () => {
      vigente = false
      clearTimeout(temporizador)
    }
  }, [texto, abierto, elegida])

  async function guardar(): Promise<void> {
    if (!elegida) return
    setGuardando(true)
    setError('')
    try {
      await client.post('/soporte/wo-reemplazos', {
        work_order_id: elegida.work_order_id,
        observacion: observacion.trim(),
      })
      onGuardado()
      onCerrar()
    } catch (err) {
      setError(mensajeError(err))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal titulo="Agregar WO Reemplazo o inconsistencia" abierto={abierto} onCerrar={onCerrar} ancho="xl">
      <div className="space-y-4">
        {error && <Aviso tono="error">{error}</Aviso>}

        {!elegida ? (
          <>
            <Campo
              etiqueta="Buscar WO"
              ayuda="Escribe al menos 3 caracteres del número de la WO."
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              autoFocus
            />
            {errorBusqueda && <Aviso tono="error">{errorBusqueda}</Aviso>}
            {buscando && <p className="text-sm text-slate-500">Buscando…</p>}
            {!buscando && texto.trim().length >= 3 && !errorBusqueda && resultados.length === 0 && (
              <p className="text-sm text-slate-500">No se encontraron WO con ese texto.</p>
            )}
            {resultados.length > 0 && (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {resultados.map((r) => (
                  <li key={r.work_order_id}>
                    <button
                      type="button"
                      disabled={r.ya_registrada}
                      onClick={() => setElegida(r)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-marca-50 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent"
                    >
                      <span className="min-w-0">
                        <span className="font-semibold text-slate-800">{r.work_order_id}</span>
                        <span className="ml-2 text-slate-500">
                          {[r.squad, r.assigned_to].filter(Boolean).join(' · ') || 'Sin squad ni asignado'}
                        </span>
                      </span>
                      <span className="flex items-center gap-2 text-slate-600">
                        <span>{formatearHoras(r.horas_aprobadas)} h</span>
                        <span>{fechaDMA(r.end_assignment_task_30)}</span>
                        {r.ya_registrada && <Chip tono="alerta">Ya registrada</Chip>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Campo etiqueta="WO" value={elegida.work_order_id} readOnly />
              <Campo etiqueta="Horas aprobadas" value={formatearHoras(elegida.horas_aprobadas)} readOnly />
              <Campo etiqueta="Fecha End Assignment Task 30" value={fechaDMA(elegida.end_assignment_task_30)} readOnly />
            </div>
            {elegida.summary && <p className="text-sm text-slate-600">{elegida.summary}</p>}
            <AreaTexto
              etiqueta="Observación"
              rows={4}
              value={observacion}
              onChange={(e) => setObservacion(e.target.value)}
            />
          </>
        )}

        <div className="flex justify-end gap-2">
          {elegida && (
            <Boton variante="secundario" onClick={() => setElegida(null)} disabled={guardando}>
              Cambiar WO
            </Boton>
          )}
          <Boton variante="secundario" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Boton>
          <Boton variante="primario" onClick={() => void guardar()} disabled={!elegida || guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      </div>
    </Modal>
  )
}
