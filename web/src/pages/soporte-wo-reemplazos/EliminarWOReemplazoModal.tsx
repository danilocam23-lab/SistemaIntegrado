// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useState } from 'react'
import client from '../../api/client'
import { mensajeError } from '../../api/hooks'
import Modal from '../../components/Modal'
import { Aviso, Boton } from '../../components/ui'
import type { WOReemplazo } from './tipos'

interface Props {
  item: WOReemplazo | null
  onCerrar: () => void
  onEliminado: () => void
}

export default function EliminarWOReemplazoModal({ item, onCerrar, onEliminado }: Props) {
  const [eliminando, setEliminando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setError('')
  }, [item])

  async function eliminar(): Promise<void> {
    if (!item) return
    setEliminando(true)
    setError('')
    try {
      await client.delete(`/soporte/wo-reemplazos/${item.id}`)
      onEliminado()
      onCerrar()
    } catch (err) {
      setError(mensajeError(err))
    } finally {
      setEliminando(false)
    }
  }

  return (
    <Modal titulo="Eliminar WO registrada" abierto={item !== null} onCerrar={onCerrar}>
      <div className="space-y-4">
        {error && <Aviso tono="error">{error}</Aviso>}
        <p className="text-sm text-slate-700">
          ¿Eliminar la WO <strong>{item?.work_order_id}</strong> de la lista de reemplazos o inconsistencias? Esta acción no se puede deshacer.
        </p>
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={onCerrar} disabled={eliminando}>
            Cancelar
          </Boton>
          <Boton variante="peligro" onClick={() => void eliminar()} disabled={eliminando}>
            {eliminando ? 'Eliminando…' : 'Eliminar'}
          </Boton>
        </div>
      </div>
    </Modal>
  )
}
