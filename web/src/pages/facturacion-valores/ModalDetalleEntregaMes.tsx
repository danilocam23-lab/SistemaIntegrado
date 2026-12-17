// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect } from 'react'
import { useLista } from '../../api/hooks'
import Modal from '../../components/Modal'
import type { FilaEntregaMesWo } from './entregasMesWo'
import SeccionOcSinWo, { type OcNoEncontrada } from './SeccionOcSinWo'
import SeccionWoNoFacturadas, { type WoNoFacturada } from './SeccionWoNoFacturadas'

export type TipoDetalleEntregaMes = 'oc-sin-wo' | 'wo-no-facturadas'

interface Props {
  fila: FilaEntregaMesWo
  tipo: TipoDetalleEntregaMes
  onCerrar: () => void
}

function ContenidoOcSinWo({ ano, mes }: { ano: number; mes: number }) {
  const { datos, cargando, error } = useLista<OcNoEncontrada>(`/facturacion/entregas-mes-wo/${ano}/${mes}/no-encontradas`)
  return <SeccionOcSinWo datos={datos} cargando={cargando} error={error} ano={ano} mes={mes} />
}

function ContenidoWoNoFacturadas({ ano, mes }: { ano: number; mes: number }) {
  const { datos, cargando, error } = useLista<WoNoFacturada>(`/facturacion/entregas-mes-wo/${ano}/${mes}/wo-no-facturadas`)
  return <SeccionWoNoFacturadas datos={datos} cargando={cargando} error={error} ano={ano} mes={mes} />
}

/** Detalle de un mes de "Entregas por mes WO": una sola tabla según la columna pulsada. */
export default function ModalDetalleEntregaMes({ fila, tipo, onCerrar }: Props) {
  const { ano, mes, nombreMes } = fila
  const esOc = tipo === 'oc-sin-wo'

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar() }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [onCerrar])

  return (
    <Modal
      abierto
      titulo={`${esOc ? 'OC SUIN sin WO' : 'WO no facturadas'} — ${nombreMes} ${ano}`}
      onCerrar={onCerrar}
      ancho="completo"
    >
      {esOc ? <ContenidoOcSinWo ano={ano} mes={mes} /> : <ContenidoWoNoFacturadas ano={ano} mes={mes} />}
    </Modal>
  )
}
