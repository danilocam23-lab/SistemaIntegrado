// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useState } from 'react'
import client from '../../api/client'
import { mensajeError } from '../../api/hooks'
import Modal from '../../components/Modal'
import { Aviso, AreaTexto, Boton } from '../../components/ui'
import type { WOReemplazo } from './tipos'

interface Props {
  item: WOReemplazo | null
  onCerrar: () => void
  onGuardado: () => void
}

export default function EditarWOReemplazoModal({ item, onCerrar, onGuardado }: Props) {
  const [observacion, setObservacion] = useState('')
  const [refrescar, setRefrescar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setObservacion(item?.observacion ?? '')
    setRefrescar(false)
    setError('')
  }, [item])

  async function guardar(): Promise<void> {
    if (!item) return
    setGuardando(true)
    setError('')
    try {
      await client.patch(`/soporte/wo-reemplazos/${item.id}`, { observacion: observacion.trim(), refrescar })
      onGuardado()
      onCerrar()
    } catch (err) {
      setError(mensajeError(err))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal titulo={`Editar WO ${item?.work_order_id ?? ''}`} abierto={item !== null} onCerrar={onCerrar}>
      <div className="space-y-4">
        {error && <Aviso tono="error">{error}</Aviso>}
        <AreaTexto etiqueta="Observación" rows={4} value={observacion} onChange={(e) => setObservacion(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={refrescar} onChange={(e) => setRefrescar(e.target.checked)} />
          <span>Actualizar horas y fecha desde Solicitudes Fábrica</span>
        </label>
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Boton>
          <Boton variante="primario" onClick={() => void guardar()} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      </div>
    </Modal>
  )
}
