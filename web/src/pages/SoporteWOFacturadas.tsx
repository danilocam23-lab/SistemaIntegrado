// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useRef, useState } from 'react'
import client from '../api/client'
import { mensajeError } from '../api/hooks'
import { Aviso, BarraFiltros, Boton, EncabezadoPagina, Icono, TablaScroll } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import CargaWOFacturadasModal from './soporte-wo-facturadas/CargaWOFacturadasModal'
import { COLUMNAS_WO_FACTURADAS } from './soporte-wo-facturadas/leerExcel'

export type ModoWOFacturadas = 'completo' | 'por_mes'

type Decimal = number | string | null

interface WOFacturada {
  id: string
  area: string | null
  oc_suin: string | null
  fecha_operacion: string | null
  pantalla: string | null
  tipo_requerimiento: string | null
  numero_devoluciones: number | null
  aplicacion: string | null
  horas_aprobadas: Decimal
  costo_oc: Decimal
  acta_aceptacion: string | null
}

interface ListadoWOFacturadas {
  registros: WOFacturada[]
  total: number
  pagina: number
  tamanio: number
  total_paginas: number
}

function fechaDMA(iso: string | null): string {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

function numero(v: Decimal): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const formatoCOP = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

function celda(fila: WOFacturada, clave: (typeof COLUMNAS_WO_FACTURADAS)[number]['clave']): string {
  switch (clave) {
    case 'fecha_operacion':
      return fechaDMA(fila.fecha_operacion)
    case 'horas_aprobadas': {
      const n = numero(fila.horas_aprobadas)
      return n === null ? '' : n.toFixed(1)
    }
    case 'costo_oc': {
      const n = numero(fila.costo_oc)
      return n === null ? '' : formatoCOP.format(n)
    }
    case 'numero_devoluciones':
      return fila.numero_devoluciones === null ? '' : String(fila.numero_devoluciones)
    default:
      return fila[clave] ?? ''
  }
}

export default function SoporteWOFacturadas() {
  const { tienePermiso } = useAuth()
  const [data, setData] = useState<ListadoWOFacturadas | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [pagina, setPagina] = useState(1)
  const [tamanio] = useState(100)
  const peticionRef = useRef(0)
  const [modo, setModo] = useState<ModoWOFacturadas>('completo')
  const [modalAbierto, setModalAbierto] = useState(false)

  async function cargar(pag: number): Promise<void> {
    const id = ++peticionRef.current
    setCargando(true)
    setError('')
    try {
      const params = new URLSearchParams({ pagina: String(pag), tamanio: String(tamanio) })
      const { data: resp } = await client.get<ListadoWOFacturadas>(`/wo-facturadas/pagina?${params}`)
      if (id !== peticionRef.current) return
      setData(resp)
    } catch (err) {
      if (id !== peticionRef.current) return
      setError(mensajeError(err))
    } finally {
      if (id === peticionRef.current) setCargando(false)
    }
  }

  useEffect(() => {
    void cargar(1)
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  function irPagina(p: number): void {
    setPagina(p)
    void cargar(p)
  }

  const datos = data?.registros ?? []
  const totalPaginas = data?.total_paginas ?? 1

  return (
    <div>
      <EncabezadoPagina
        icono={<Icono nombre="facturacion" />}
        titulo="WO facturadas"
        acciones={
          tienePermiso('soporte.wo_facturadas.editar') && (
            <Boton variante="primario" onClick={() => setModalAbierto(true)}>
              Cargar desde Excel
            </Boton>
          )
        }
      />
      <BarraFiltros>
        <fieldset className="flex items-center gap-4 text-sm text-slate-700">
          <legend className="sr-only">Modo de carga</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="modo-wo-facturadas"
              checked={modo === 'completo'}
              onChange={() => setModo('completo')}
            />
            <span>Completo</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="modo-wo-facturadas"
              checked={modo === 'por_mes'}
              onChange={() => setModo('por_mes')}
            />
            <span>Por mes</span>
          </label>
        </fieldset>
        <p className="text-xs text-slate-500">
          Modo de carga: «Completo» borra TODOS los registros de WO facturadas y vuelve a cargar; «Por mes» solo añade datos.
        </p>
      </BarraFiltros>

      {error && <Aviso tono="error">{error}</Aviso>}

      <div className="mb-2 text-right text-xs text-slate-500">
        Página {data?.pagina ?? 1} de {totalPaginas} — {data?.total ?? 0} registros totales
      </div>

      {data && totalPaginas > 1 && (
        <div className="mb-2 flex items-center justify-center gap-2">
          <Boton variante="secundario" tamano="sm" onClick={() => irPagina(1)} disabled={cargando || pagina <= 1}>
            «
          </Boton>
          <Boton variante="secundario" tamano="sm" onClick={() => irPagina(pagina - 1)} disabled={cargando || pagina <= 1}>
            ‹ Anterior
          </Boton>
          <span className="text-sm font-medium text-slate-700">
            {pagina} / {totalPaginas}
          </span>
          <Boton variante="secundario" tamano="sm" onClick={() => irPagina(pagina + 1)} disabled={cargando || pagina >= totalPaginas}>
            Siguiente ›
          </Boton>
          <Boton variante="secundario" tamano="sm" onClick={() => irPagina(totalPaginas)} disabled={cargando || pagina >= totalPaginas}>
            »
          </Boton>
        </div>
      )}

      {cargando ? (
        <p className="p-4 text-sm text-slate-500">Cargando…</p>
      ) : (
        <TablaScroll>
          <table className="tabla min-w-max">
            <thead className="sticky top-0 z-10">
              <tr>
                {COLUMNAS_WO_FACTURADAS.map((c) => (
                  <th key={c.clave}>{c.etiqueta}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {datos.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNAS_WO_FACTURADAS.length} className="text-center text-slate-500">
                    Sin registros
                  </td>
                </tr>
              ) : (
                datos.map((fila) => (
                  <tr key={fila.id}>
                    {COLUMNAS_WO_FACTURADAS.map((c) => (
                      <td key={c.clave}>{celda(fila, c.clave)}</td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TablaScroll>
      )}

      <CargaWOFacturadasModal
        abierto={modalAbierto}
        modo={modo}
        onCerrar={() => setModalAbierto(false)}
        onCargado={() => irPagina(1)}
      />
    </div>
  )
}
