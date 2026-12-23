// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useMemo, useState } from 'react'
import client from '../api/client'
import { mensajeError, useLista } from '../api/hooks'
import type { Requerimiento, Tarifa } from '../types'
import { Aviso, BarraFiltros, EncabezadoPagina, Icono, Kpi, Selector, TablaScroll } from '../components/ui'
import { MESES_ES } from '../constantes'
import {
  dineroAprobadasPeriodo,
  filtrarMesAprobacion,
  filtrarMesWo,
  hayFiltroPeriodo,
  notaMesWo,
  type FiltroPeriodo,
} from './facturacion-valores/filtroPeriodo'
import {
  agruparPorMesAprobacion,
  horasFacturables,
  mapaTarifasPorRamificacion,
  tarifasDuplicadasConflicto,
  type FilaMesAprobacion,
} from './facturacion-valores/agruparPorMesAprobacion'
import {
  prepararFilasEntregaMesWo,
  totalesEntregaMesWo,
  type EntregaMesWo,
  type FilaEntregaMesWo,
} from './facturacion-valores/entregasMesWo'
import ModalEntregasMes from './facturacion-valores/ModalEntregasMes'
import ModalDetalleEntregaMes, { type TipoDetalleEntregaMes } from './facturacion-valores/ModalDetalleEntregaMes'

interface RegistroSoporte {
  Work_Order_ID: string
  End_Assignment_Task_30: string
  Horas_Estimadas: string
}

interface ListadoResponse {
  registros: RegistroSoporte[]
}

function numero(valor: string | undefined): number {
  const texto = (valor ?? '').trim().replace(/\s/g, '')
  if (!texto) return 0
  const normalizado = texto.includes(',')
    ? texto.replace(/\./g, '').replace(',', '.')
    : texto
  const resultado = Number(normalizado)
  return Number.isFinite(resultado) ? resultado : 0
}

export default function FacturacionValoresProyecto() {
  const [registros, setRegistros] = useState<RegistroSoporte[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const { datos: tarifas, error: errorTarifas, cargando: cargandoTarifas } = useLista<Tarifa>('/tarifas')
  const { datos: requerimientos, error: errorRequerimientos, cargando: cargandoRequerimientos } = useLista<Requerimiento>('/requerimientos')

  const [detalleEntrega, setDetalleEntrega] = useState<{ fila: FilaEntregaMesWo; tipo: TipoDetalleEntregaMes } | null>(null)
  const { datos: entregasMesWo, error: errorEntregasWo, cargando: cargandoEntregasWo } =
    useLista<EntregaMesWo>('/facturacion/entregas-mes-wo')

  useEffect(() => {
    client
      .get<ListadoResponse>('/soporte/solicitudes-fabrica/resumen')
      .then((respuesta) => setRegistros(respuesta.data.registros ?? []))
      .catch((err) => setError(mensajeError(err)))
      .finally(() => setCargando(false))
  }, [])

  const filasPorAno = useMemo(() => {
    const anoActual = String(new Date().getFullYear())
    const tarifasSoporte = mapaTarifasPorRamificacion(tarifas, 'soporte')
    const agrupadas = new Map<string, { wo: Set<string>; horas: number; valorHora: number | null }>()
    registros.forEach((registro) => {
      const workOrder = registro.Work_Order_ID?.trim()
      if (!workOrder) return

      const fecha = registro.End_Assignment_Task_30?.trim() ?? ''
      const tieneAno = /^\d{4}/.test(fecha)
      const ano = tieneAno ? fecha.slice(0, 4) : 'Sin fecha'
      const fila = agrupadas.get(ano) ?? {
        wo: new Set<string>(),
        horas: 0,
        valorHora: tarifasSoporte.get(tieneAno ? ano : anoActual) ?? null,
      }
      fila.wo.add(workOrder)
      fila.horas += numero(registro.Horas_Estimadas)
      agrupadas.set(ano, fila)
    })
    return Array.from(agrupadas.entries()).sort(([a], [b]) => {
      if (a === 'Sin fecha') return 1
      if (b === 'Sin fecha') return -1
      return b.localeCompare(a)
    })
  }, [registros, tarifas])

  const filasEntregasPorAno = useMemo(() => {
    const anoActual = String(new Date().getFullYear())
    const tarifasFabrica = mapaTarifasPorRamificacion(tarifas, 'fábrica')
    const agrupadas = new Map<string, { entregas: number; horas: number; valorHora: number | null }>()
    requerimientos.forEach((requerimiento) => {
      requerimiento.entregas?.forEach((entrega) => {
        const fecha = entrega.fecha_comprometida?.trim() ?? ''
        const tieneAno = /^\d{4}/.test(fecha)
        const ano = tieneAno ? fecha.slice(0, 4) : 'Sin fecha'
        const fila = agrupadas.get(ano) ?? {
          entregas: 0,
          horas: 0,
          valorHora: tarifasFabrica.get(tieneAno ? ano : anoActual) ?? null,
        }
        fila.entregas += 1
        fila.horas += horasFacturables(entrega)
        agrupadas.set(ano, fila)
      })
    })
    return Array.from(agrupadas.entries()).sort(([a], [b]) => {
      if (a === 'Sin fecha') return 1
      if (b === 'Sin fecha') return -1
      return b.localeCompare(a)
    })
  }, [requerimientos, tarifas])

  const filasEntregasPorEstado = useMemo(() => {
    const anoActual = String(new Date().getFullYear())
    const tarifasFabrica = mapaTarifasPorRamificacion(tarifas, 'fábrica')
    const agrupadas = new Map<string, {
      division: string
      ano: string
      entregas: number
      horas: number
      valorHora: number | null
    }>()
    requerimientos.forEach((requerimiento) => {
      requerimiento.entregas?.forEach((entrega) => {
        const fecha = entrega.fecha_comprometida?.trim() ?? ''
        const tieneAno = /^\d{4}/.test(fecha)
        const ano = tieneAno ? fecha.slice(0, 4) : 'Sin fecha'
        const estado = (entrega.estado ?? '').trim().toUpperCase()
        const division = estado === 'APROBADA' ? 'APROBADA' : 'Resto de estados'
        const clave = `${division}|${ano}`
        const fila = agrupadas.get(clave) ?? {
          division,
          ano,
          entregas: 0,
          horas: 0,
          valorHora: tarifasFabrica.get(tieneAno ? ano : anoActual) ?? null,
        }
        fila.entregas += 1
        fila.horas += horasFacturables(entrega)
        agrupadas.set(clave, fila)
      })
    })
    return Array.from(agrupadas.values()).sort((a, b) => {
      if (a.division !== b.division) return a.division === 'APROBADA' ? -1 : 1
      if (a.ano === 'Sin fecha') return 1
      if (b.ano === 'Sin fecha') return -1
      return b.ano.localeCompare(a.ano)
    })
  }, [requerimientos, tarifas])

  const [filaDetalle, setFilaDetalle] = useState<FilaMesAprobacion | null>(null)
  const [filtroPeriodo, setFiltroPeriodo] = useState<FiltroPeriodo>({ ano: '', mes: '' })
  const filasMesAprobacionTodas = useMemo(
    () => agruparPorMesAprobacion(requerimientos, tarifas),
    [requerimientos, tarifas],
  )
  const filasPorMesAprobacion = useMemo(
    () => filtrarMesAprobacion(filasMesAprobacionTodas, filtroPeriodo),
    [filasMesAprobacionTodas, filtroPeriodo],
  )
  const totalesMesAprobacion = useMemo(() => ({
    entregas: filasPorMesAprobacion.reduce((total, f) => total + f.entregas.length, 0),
    horas: filasPorMesAprobacion.reduce((total, f) => total + f.horas, 0),
    valorTotal: filasPorMesAprobacion.reduce(
      (total, f) => total + (f.valorHora === null ? 0 : f.horas * f.valorHora),
      0,
    ),
  }), [filasPorMesAprobacion])

  const filasEntregasMesWoTodas = useMemo(
    () => prepararFilasEntregaMesWo(entregasMesWo, mapaTarifasPorRamificacion(tarifas, 'soporte')),
    [entregasMesWo, tarifas],
  )
  const filasEntregasMesWo = useMemo(
    () => filtrarMesWo(filasEntregasMesWoTodas, filtroPeriodo),
    [filasEntregasMesWoTodas, filtroPeriodo],
  )
  const notaMesWoTexto = notaMesWo(filtroPeriodo)
  const filtroActivo = hayFiltroPeriodo(filtroPeriodo)
  const anosDisponibles = useMemo(() => {
    const anos = new Set<string>()
    filasMesAprobacionTodas.forEach((f) => { if (f.ano !== 'Sin fecha') anos.add(f.ano) })
    filasEntregasMesWoTodas.forEach((f) => anos.add(String(f.ano)))
    return Array.from(anos).sort((a, b) => b.localeCompare(a))
  }, [filasMesAprobacionTodas, filasEntregasMesWoTodas])
  const totalesEntregasMesWo = useMemo(() => totalesEntregaMesWo(filasEntregasMesWo), [filasEntregasMesWo])

  const duplicadosTarifas = useMemo(
    () => tarifasDuplicadasConflicto(tarifas, ['soporte', 'fábrica']),
    [tarifas],
  )

  const errorVisible = error || errorTarifas || errorRequerimientos || errorEntregasWo
  const cargandoVisible = cargando || cargandoTarifas || cargandoRequerimientos
  const totales = useMemo(() => ({
    wo: filasPorAno.reduce((total, [, valores]) => total + valores.wo.size, 0),
    horas: filasPorAno.reduce((total, [, valores]) => total + valores.horas, 0),
    valorTotal: filasPorAno.reduce(
      (total, [, valores]) => total + (valores.valorHora === null ? 0 : valores.horas * valores.valorHora),
      0,
    ),
  }), [filasPorAno])
  const totalesEntregas = useMemo(() => ({
    entregas: filasEntregasPorAno.reduce((total, [, valores]) => total + valores.entregas, 0),
    horas: filasEntregasPorAno.reduce((total, [, valores]) => total + valores.horas, 0),
    valorTotal: filasEntregasPorAno.reduce(
      (total, [, valores]) => total + (valores.valorHora === null ? 0 : valores.horas * valores.valorHora),
      0,
    ),
  }), [filasEntregasPorAno])
  const totalesEntregasEstado = useMemo(() => ({
    entregas: filasEntregasPorEstado.reduce((total, valores) => total + valores.entregas, 0),
    horas: filasEntregasPorEstado.reduce((total, valores) => total + valores.horas, 0),
    valorTotal: filasEntregasPorEstado.reduce(
      (total, valores) => total + (valores.valorHora === null ? 0 : valores.horas * valores.valorHora),
      0,
    ),
  }), [filasEntregasPorEstado])
  const totalAprobadas = useMemo(
    () => filasEntregasPorEstado
      .filter((valores) => valores.division === 'APROBADA')
      .reduce((total, valores) => total + (valores.valorHora === null ? 0 : valores.horas * valores.valorHora), 0),
    [filasEntregasPorEstado],
  )
  const dineroSoporte = totalesEntregasMesWo.valorTotal
  const dineroAprobadas = useMemo(
    () => (filtroActivo ? dineroAprobadasPeriodo(requerimientos, tarifas, filtroPeriodo) : totalAprobadas),
    [filtroActivo, requerimientos, tarifas, filtroPeriodo, totalAprobadas],
  )
  const totalDinero = dineroSoporte + dineroAprobadas

  const formatoMoneda = (valor: number) => valor.toLocaleString('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  })

  return (
    <div className="space-y-4">
      <EncabezadoPagina
        icono={<Icono nombre="facturacion" />}
        titulo="Facturación — Valores de proyecto"
        descripcion="Valores de proyecto."
      />
      {errorVisible && <Aviso tono="error">{errorVisible}</Aviso>}
      {duplicadosTarifas.length > 0 && (
        <Aviso tono="alerta">
          Hay tarifas duplicadas con valores distintos (se usa la última registrada):{' '}
          {duplicadosTarifas
            .map((d) => `${d.ramificacion === 'soporte' ? 'Soporte' : 'Fábrica'} ${d.anio} (${d.valores.join(' / ')})`)
            .join('; ')}.
        </Aviso>
      )}
      <BarraFiltros titulo="Filtro por período (aplica a las tarjetas y a las tablas de entregas por mes)">
        <Selector
          etiqueta="Año"
          compacto
          value={filtroPeriodo.ano}
          onChange={(e) => setFiltroPeriodo((f) => ({ ...f, ano: e.target.value }))}
        >
          <option value="">Todos</option>
          {anosDisponibles.map((ano) => <option key={ano} value={ano}>{ano}</option>)}
        </Selector>
        <Selector
          etiqueta="Mes"
          compacto
          value={filtroPeriodo.mes}
          onChange={(e) => setFiltroPeriodo((f) => ({ ...f, mes: e.target.value }))}
        >
          <option value="">Todos</option>
          {MESES_ES.map((nombre, i) => <option key={nombre} value={String(i + 1)}>{nombre}</option>)}
        </Selector>
      </BarraFiltros>
      <div className="grid gap-4 md:grid-cols-3">
        <Kpi
          rotulo="Dinero de soporte"
          valor={formatoMoneda(dineroSoporte)}
          nota={notaMesWoTexto ?? (filtroActivo ? 'Filtrado por período' : undefined)}
          acento="#059669"
        />
        <Kpi
          rotulo="Dinero entregas aprobadas"
          valor={formatoMoneda(dineroAprobadas)}
          nota={filtroActivo ? 'Filtrado por período' : undefined}
          acento="#7c3aed"
        />
        <Kpi
          rotulo="Total dinero"
          valor={formatoMoneda(totalDinero)}
          nota={filtroActivo ? 'Filtrado por período' : undefined}
          acento="#d97706"
        />
      </div>
      <div className="tarjeta overflow-hidden">
        <TablaScroll plano>
        <table className="tabla">
          <thead>
            <tr>
              <th className="text-center">Año</th>
              <th className="text-center">Cantidad de WO</th>
              <th className="text-center">Cantidad de horas</th>
              <th className="text-center">Valor hora</th>
              <th className="text-center">Valor total</th>
            </tr>
          </thead>
          <tbody>
            {cargandoVisible ? (
              <tr>
                <td colSpan={5} className="p-3 text-center text-slate-400">Cargando…</td>
              </tr>
            ) : filasPorAno.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-3 text-center text-slate-400">Sin registros</td>
              </tr>
            ) : (
              filasPorAno.map(([ano, valores]) => (
                <tr key={ano} className="text-center">
                  <td className="font-semibold">{ano}</td>
                  <td>{valores.wo.size}</td>
                  <td>{valores.horas.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                  <td>
                    {valores.valorHora === null
                      ? '—'
                      : formatoMoneda(valores.valorHora)}
                  </td>
                  <td>
                    {valores.valorHora === null
                      ? '—'
                      : formatoMoneda(valores.horas * valores.valorHora)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {!cargandoVisible && filasPorAno.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-marca-osc bg-slate-100 text-center font-bold">
               <td>Totales</td>
               <td>{totales.wo}</td>
               <td>{totales.horas.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
               <td>—</td>
               <td>{formatoMoneda(totales.valorTotal)}</td>
              </tr>
            </tfoot>
          )}
        </table>
        </TablaScroll>
      </div>
      <p className="text-xs text-slate-500">
        Nota: los registros sin año se conservan en la fila <strong>Sin fecha</strong> y usan la tarifa del año actual.
      </p>
      <div>
        <h2 className="titulo-seccion mb-2">Valores de entregas</h2>
        <div className="tarjeta overflow-hidden">
          <TablaScroll plano>
          <table className="tabla">
            <thead>
              <tr>
                <th className="text-center">Año</th>
                <th className="text-center">Cantidad de entregas</th>
                <th className="text-center">Cantidad de horas</th>
                <th className="text-center">Valor hora</th>
                <th className="text-center">Valor total</th>
              </tr>
            </thead>
            <tbody>
              {cargandoVisible ? (
                <tr>
                  <td colSpan={5} className="p-3 text-center text-slate-400">Cargando…</td>
                </tr>
              ) : filasEntregasPorAno.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-3 text-center text-slate-400">Sin registros</td>
                </tr>
              ) : (
                filasEntregasPorAno.map(([ano, valores]) => (
                  <tr key={ano} className="text-center">
                    <td className="font-semibold">{ano}</td>
                    <td>{valores.entregas}</td>
                    <td>{valores.horas.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                    <td>
                      {valores.valorHora === null ? '—' : formatoMoneda(valores.valorHora)}
                    </td>
                    <td>
                      {valores.valorHora === null ? '—' : formatoMoneda(valores.horas * valores.valorHora)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {!cargandoVisible && filasEntregasPorAno.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-marca-osc bg-slate-100 text-center font-bold">
                  <td>Totales</td>
                  <td>{totalesEntregas.entregas}</td>
                  <td>{totalesEntregas.horas.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                  <td>—</td>
                  <td>{formatoMoneda(totalesEntregas.valorTotal)}</td>
                </tr>
              </tfoot>
            )}
          </table>
          </TablaScroll>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Nota: el año de las entregas se toma de <strong>F. Comprometida</strong>; las entregas sin fecha se conservan en <strong>Sin fecha</strong>.
        </p>
      </div>
      <div>
        <h2 className="titulo-seccion mb-2">Entregas por estado</h2>
        <div className="tarjeta overflow-hidden">
          <TablaScroll plano>
          <table className="tabla">
            <thead>
              <tr>
                <th className="text-center">División</th>
                <th className="text-center">Año</th>
                <th className="text-center">Cantidad de entregas</th>
                <th className="text-center">Cantidad de horas</th>
                <th className="text-center">Valor hora</th>
                <th className="text-center">Valor total</th>
              </tr>
            </thead>
            <tbody>
              {cargandoVisible ? (
                <tr>
                  <td colSpan={6} className="p-3 text-center text-slate-400">Cargando…</td>
                </tr>
              ) : filasEntregasPorEstado.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-3 text-center text-slate-400">Sin registros</td>
                </tr>
              ) : (
                filasEntregasPorEstado.map((valores) => (
                  <tr key={`${valores.division}-${valores.ano}`} className="text-center">
                    <td className="font-semibold">{valores.division}</td>
                    <td>{valores.ano}</td>
                    <td>{valores.entregas}</td>
                    <td>{valores.horas.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                    <td>
                      {valores.valorHora === null ? '—' : formatoMoneda(valores.valorHora)}
                    </td>
                    <td>
                      {valores.valorHora === null ? '—' : formatoMoneda(valores.horas * valores.valorHora)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {!cargandoVisible && filasEntregasPorEstado.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-marca-osc bg-slate-100 text-center font-bold">
                  <td colSpan={2}>Totales</td>
                  <td>{totalesEntregasEstado.entregas}</td>
                  <td>{totalesEntregasEstado.horas.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                  <td>—</td>
                  <td>{formatoMoneda(totalesEntregasEstado.valorTotal)}</td>
                </tr>
              </tfoot>
            )}
          </table>
          </TablaScroll>
        </div>
      </div>
      <div>
        <h2 className="titulo-seccion mb-2">Entregas por mes de aprobación</h2>
        <div className="tarjeta overflow-hidden">
          <TablaScroll plano>
          <table className="tabla">
            <thead>
              <tr>
                <th className="text-center">Año</th>
                <th className="text-center">Mes de aprobación</th>
                <th className="text-center">Cantidad de entregas</th>
                <th className="text-center">Cantidad de horas</th>
                <th className="text-center">Valor hora</th>
                <th className="text-center">Valor total</th>
              </tr>
            </thead>
            <tbody>
              {cargandoVisible ? (
                <tr>
                  <td colSpan={6} className="p-3 text-center text-slate-400">Cargando…</td>
                </tr>
              ) : filasPorMesAprobacion.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-3 text-center text-slate-400">
                    {filtroActivo ? 'Sin registros para el filtro seleccionado' : 'Sin registros'}
                  </td>
                </tr>
              ) : (
                filasPorMesAprobacion.map((fila) => (
                  <tr key={fila.clave} className="text-center tabular-nums">
                    <td className="font-semibold">{fila.ano}</td>
                    <td>{fila.mes}</td>
                    <td>
                      {fila.entregas.length > 0 ? (
                        <button
                          type="button"
                          className="enlace-accion"
                          aria-label={`Ver detalle de ${fila.entregas.length} entregas de ${fila.mes} ${fila.ano}`}
                          onClick={() => setFilaDetalle(fila)}
                        >
                          {fila.entregas.length}
                        </button>
                      ) : 0}
                    </td>
                    <td>{fila.horas.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                    <td>{fila.valorHora === null ? '—' : formatoMoneda(fila.valorHora)}</td>
                    <td>{fila.valorHora === null ? '—' : formatoMoneda(fila.horas * fila.valorHora)}</td>
                  </tr>
                ))
              )}
            </tbody>
            {!cargandoVisible && filasPorMesAprobacion.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-marca-osc bg-slate-100 text-center font-bold tabular-nums">
                  <td colSpan={2}>Totales</td>
                  <td>{totalesMesAprobacion.entregas}</td>
                  <td>{totalesMesAprobacion.horas.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                  <td>—</td>
                  <td>{formatoMoneda(totalesMesAprobacion.valorTotal)}</td>
                </tr>
              </tfoot>
            )}
          </table>
          </TablaScroll>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Nota: el año se toma de <strong>F. aprobación</strong> (si falta, de F. comprometida). La fila <strong>Sin mes</strong> agrupa entregas APROBADA sin mes de aprobación.
        </p>
      </div>
      <div>
        <h2 className="titulo-seccion mb-2">Entregas por mes de aprobación WO</h2>
        {notaMesWoTexto && <p className="mb-2 text-xs text-slate-500">{notaMesWoTexto}</p>}
        <div className="tarjeta overflow-hidden">
          <TablaScroll plano>
          <table className="tabla">
            <thead>
              <tr>
                <th className="text-center">Año</th>
                <th className="text-center">Mes de aprobación</th>
                <th className="text-center">Cantidad OC SUIN</th>
                <th className="text-center">Horas aprobadas</th>
                <th className="text-center">Valor hora soporte</th>
                <th className="text-center">Valor total</th>
                <th className="text-center">Cantidad Work Order ID</th>
                <th className="text-center">OC sin WO</th>
                <th className="text-center">WO no facturadas</th>
                <th className="text-center">Horas aprobadas WO</th>
              </tr>
            </thead>
            <tbody>
              {cargandoVisible || cargandoEntregasWo ? (
                <tr>
                  <td colSpan={10} className="p-3 text-center text-slate-400">Cargando…</td>
                </tr>
              ) : filasEntregasMesWo.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-3 text-center text-slate-400">
                    {filtroActivo ? 'Sin registros para el filtro seleccionado' : 'Sin datos'}
                  </td>
                </tr>
              ) : (
                filasEntregasMesWo.map((fila) => (
                  <tr key={fila.clave} className="text-center tabular-nums">
                    <td className="font-semibold">{fila.ano}</td>
                    <td>{fila.nombreMes}</td>
                    <td>{fila.cantidad_oc_suin}</td>
                    <td>{fila.horas_aprobadas.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                    <td>
                      {fila.valorHora === null ? (
                        <span title={`Sin tarifa de soporte para ${fila.ano}`}>—</span>
                      ) : formatoMoneda(fila.valorHora)}
                    </td>
                    <td>
                      {fila.valorTotal === null ? (
                        <span title={`Sin tarifa de soporte para ${fila.ano}`}>—</span>
                      ) : formatoMoneda(fila.valorTotal)}
                    </td>
                    <td>{fila.cantidad_wo}</td>
                    {([
                      ['oc-sin-wo', 'OC sin WO', fila.cantidad_no_encontradas],
                      ['wo-no-facturadas', 'WO no facturadas', fila.cantidad_wo_no_facturadas],
                    ] as const).map(([tipo, rotulo, cantidad]) => (
                      <td key={tipo}>
                        {cantidad > 0 ? (
                          <button
                            type="button"
                            className="enlace-accion enlace-accion-alerta tabular-nums"
                            title={`Ver detalle de ${rotulo}`}
                            aria-label={`Ver detalle de ${rotulo} de ${fila.nombreMes} ${fila.ano}`}
                            onClick={() => setDetalleEntrega({ fila, tipo })}
                          >
                            {cantidad}
                          </button>
                        ) : (
                          <span className="text-slate-600">{cantidad}</span>
                        )}
                      </td>
                    ))}
                    <td>{fila.horas_aprobadas_wo.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                  </tr>
                ))
              )}
            </tbody>
            {!cargandoVisible && !cargandoEntregasWo && filasEntregasMesWo.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-marca-osc bg-slate-100 text-center font-bold tabular-nums">
                  <td colSpan={2}>Totales</td>
                  <td>{totalesEntregasMesWo.cantidad_oc_suin}</td>
                  <td>{totalesEntregasMesWo.horas_aprobadas.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                  <td></td>
                  <td>{formatoMoneda(totalesEntregasMesWo.valorTotal)}</td>
                  <td>{totalesEntregasMesWo.cantidad_wo}</td>
                  <td>{totalesEntregasMesWo.cantidad_no_encontradas}</td>
                  <td>{totalesEntregasMesWo.cantidad_wo_no_facturadas}</td>
                  <td>{totalesEntregasMesWo.horas_aprobadas_wo.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                </tr>
              </tfoot>
            )}
          </table>
          </TablaScroll>
        </div>
      </div>
      {detalleEntrega && (
        <ModalDetalleEntregaMes
          fila={detalleEntrega.fila}
          tipo={detalleEntrega.tipo}
          onCerrar={() => setDetalleEntrega(null)}
        />
      )}
      <ModalEntregasMes fila={filaDetalle} onCerrar={() => setFilaDetalle(null)} formatoMoneda={formatoMoneda} />
    </div>
  )
}
