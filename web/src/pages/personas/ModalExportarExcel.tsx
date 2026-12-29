// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import Modal from '../../components/Modal'
import { Boton } from '../../components/ui'

interface Props {
  abierto: boolean
  /** Cantidad de personas LT_EPM en el listado filtrado. */
  totalEpm: number
  /** Cantidad total de personas en el listado filtrado. */
  total: number
  onElegir: (incluirEpm: boolean) => void
  onCerrar: () => void
}

/** Pregunta si el Excel incluye a las personas de EPM (rol LT_EPM) del listado filtrado. */
export function ModalExportarExcel({ abierto, totalEpm, total, onElegir, onCerrar }: Props) {
  return (
    <Modal titulo="Exportar a Excel" abierto={abierto} onCerrar={onCerrar}>
      <div className="space-y-3 text-sm text-slate-700">
        <p>¿Quieres incluir a las personas de EPM (rol LT_EPM) en el archivo?</p>
        <p className="text-slate-500">
          El listado filtrado tiene {total} {total === 1 ? 'persona' : 'personas'}, de las cuales {totalEpm}{' '}
          {totalEpm === 1 ? 'es' : 'son'} LT_EPM.
        </p>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Boton onClick={onCerrar}>Cancelar</Boton>
          <Boton onClick={() => onElegir(false)} disabled={total - totalEpm === 0}>
            Excluir personas EPM
          </Boton>
          <Boton variante="exito" onClick={() => onElegir(true)}>
            Incluir personas EPM
          </Boton>
        </div>
      </div>
    </Modal>
  )
}
