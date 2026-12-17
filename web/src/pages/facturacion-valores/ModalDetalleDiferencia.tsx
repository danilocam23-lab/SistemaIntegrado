// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect } from 'react'
import * as XLSX from 'xlsx'
import { useLista } from '../../api/hooks'
import Modal from '../../components/Modal'
import { Boton } from '../../components/ui'
import CuadreDiferencia from './CuadreDiferencia'
import type { FilaEntregaMesWo } from './entregasMesWo'
import SeccionOcSinWo, { filasExcelOcSinWo, type OcNoEncontrada } from './SeccionOcSinWo'
import SeccionWoNoFacturadas, { filasExcelWoNoFacturadas, type WoNoFacturada } from './SeccionWoNoFacturadas'

interface Props {
  fila: FilaEntregaMesWo
  onCerrar: () => void
}

/** Detalle de la Diferencia de un mes: WO no facturadas (X) frente a OC SUIN sin WO (Y). */
export default function ModalDetalleDiferencia({ fila, onCerrar }: Props) {
  const { ano, mes, nombreMes } = fila
  const base = `/facturacion/entregas-mes-wo/${ano}/${mes}`
  const wo = useLista<WoNoFacturada>(`${base}/wo-no-facturadas`)
  const oc = useLista<OcNoEncontrada>(`${base}/no-encontradas`)

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar() }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [onCerrar])

  const puedeExportar = !wo.cargando && !oc.cargando && !wo.error && !oc.error

  const exportarTodo = () => {
    const libro = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasExcelWoNoFacturadas(wo.datos)), 'WO no facturadas')
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasExcelOcSinWo(oc.datos)), 'OC SUIN sin WO')
    XLSX.writeFile(libro, `detalle_diferencia_${ano}-${String(mes).padStart(2, '0')}.xlsx`)
  }

  return (
    <Modal
      abierto
      titulo={`Detalle de la diferencia — ${nombreMes} ${ano}`}
      onCerrar={onCerrar}
      ancho="completo"
      acciones={puedeExportar ? <Boton tamano="sm" onClick={exportarTodo}>Exportar todo</Boton> : undefined}
    >
      <CuadreDiferencia fila={fila} />
      <SeccionWoNoFacturadas datos={wo.datos} cargando={wo.cargando} error={wo.error} ano={ano} mes={mes} />
      <SeccionOcSinWo datos={oc.datos} cargando={oc.cargando} error={oc.error} ano={ano} mes={mes} />
    </Modal>
  )
}
