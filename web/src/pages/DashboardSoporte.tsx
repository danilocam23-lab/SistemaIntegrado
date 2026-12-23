// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useEffect, useRef, useState } from 'react'
import { Bar, BarChart, CartesianGrid, LabelList, Tooltip, XAxis, YAxis } from 'recharts'
import client from '../api/client'
import { mensajeError } from '../api/hooks'
import Modal from '../components/Modal'
import { Aviso, BarraFiltros, Boton, Campo, EncabezadoPagina, FiltroDesplegable, Icono, Kpi, TablaScroll } from '../components/ui'
import {
  COLOR_GRAFICA,
  ContenedorGrafica,
  TooltipGrafica,
  ejeCategoria,
  ejeValor,
  etiquetaBarra,
  rejilla,
} from '../components/ui/graficas'

type Dimension = 'lider' | 'task' | 'asgrp' | 'ci'

interface Grupo {
  nombre: string
  cantidad: number
}

interface AgregadoDashboard {
  total_wo: number
  lideres: Grupo[]
  tasks: Grupo[]
  asgrp: Grupo[]
  ci: Grupo[]
}

interface OpcionesDashboard {
  lideres: string[]
  tasks: string[]
  asgrp: string[]
  ci: string[]
}

interface FilaWO {
  wo: string
  ci: string
  asgrp: string
  lider: string
  status: string
  task: string
}

interface RespuestaDetalle {
  dimension: string
  valor: string | null
  total: number
  wos: FilaWO[]
}

interface DetalleAbierto {
  titulo: string
  subtitulo: string
  cargando: boolean
  error: string
  filas: FilaWO[]
}

const ETIQUETAS: Record<Dimension, string> = { lider: 'Líder', task: 'Task', asgrp: 'ASGRP', ci: 'CI' }
const TITULOS: Record<Dimension, string> = {
  lider: 'WO por Líder',
  task: 'WO por Task',
  asgrp: 'WO por ASGRP',
  ci: 'WO por CI',
}
const DESCRIPCIONES: Record<Dimension, string> = {
  lider: 'Work Orders únicas por líder',
  task: 'Una WO cuenta una vez por cada Task Name (10/20/30) no vacío',
  asgrp: 'Work Orders únicas por grupo asignado',
  ci: 'Work Orders únicas por Configuration Item',
}

const MAX_BARRAS_CI = 15
const ALTO_MAXIMO_TARJETA = 480
const PX_POR_CARACTER = 6.6
const ANCHO_EJE_MIN = 120
const ANCHO_EJE_MAX = 380

function recortar(texto: string, max = 22): string {
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto
}

/** Tarjeta con tabla Nombre | Cantidad de WO; todas las filas, con scroll vertical interno. */
function TarjetaTabla({
  titulo,
  descripcion,
  etiqueta,
  grupos,
  onAbrirGrupo,
  onAbrirTodo,
}: {
  titulo: string
  descripcion: string
  etiqueta: string
  grupos: Grupo[]
  onAbrirGrupo: (grupo: Grupo) => void
  onAbrirTodo: () => void
}) {
  return (
    <div className="tarjeta min-w-0">
      <div className="tarjeta-encabezado">
        <div className="min-w-0">
          <h3 className="titulo-seccion truncate">{titulo}</h3>
          <p className="subtitulo-pagina">{`${descripcion}. Clic en una fila para ver el detalle`}</p>
        </div>
        <Boton tamano="sm" variante="secundario" onClick={onAbrirTodo} disabled={grupos.length === 0}>
          Ver detalle
        </Boton>
      </div>
      <div className="tarjeta-pad">
        {grupos.length === 0 ? (
          <div className="flex h-[220px] items-center justify-center text-center text-sm text-slate-400">
            Sin datos para el filtro actual
          </div>
        ) : (
          <div className="overflow-y-auto" style={{ maxHeight: ALTO_MAXIMO_TARJETA }}>
            <TablaScroll plano>
              <table className="tabla">
                <thead>
                  <tr>
                    <th>{etiqueta}</th>
                    <th className="text-right">Cantidad de WO</th>
                  </tr>
                </thead>
                <tbody>
                  {grupos.map((g) => (
                    <tr
                      key={g.nombre}
                      className="cursor-pointer"
                      tabIndex={0}
                      onClick={() => onAbrirGrupo(g)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onAbrirGrupo(g)
                        }
                      }}
                    >
                      <td>{g.nombre}</td>
                      <td className="text-right tabular-nums">{g.cantidad.toLocaleString('es-CO')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TablaScroll>
          </div>
        )}
      </div>
    </div>
  )
}

export default function DashboardSoporte() {
  const [agregado, setAgregado] = useState<AgregadoDashboard | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [detalle, setDetalle] = useState<DetalleAbierto | null>(null)
  const peticionDetalle = useRef(0)
  const peticionAgregado = useRef(0)

  const [opciones, setOpciones] = useState<OpcionesDashboard>({ lideres: [], tasks: [], asgrp: [], ci: [] })
  const [filtroLider, setFiltroLider] = useState<Set<string>>(new Set())
  const [filtroTask, setFiltroTask] = useState<Set<string>>(new Set())
  const [filtroCi, setFiltroCi] = useState<Set<string>>(new Set())
  const [filtroAsgrp, setFiltroAsgrp] = useState<Set<string>>(new Set())
  const [fechaDesde, setFechaDesde] = useState('')
  const [fechaHasta, setFechaHasta] = useState('')

  const hayFiltros =
    filtroLider.size > 0 ||
    filtroTask.size > 0 ||
    filtroCi.size > 0 ||
    filtroAsgrp.size > 0 ||
    fechaDesde !== '' ||
    fechaHasta !== ''

  /** Parámetros de consulta con los filtros activos (los multivalor se repiten). */
  const construirParams = useCallback(
    (extra?: Record<string, string>): URLSearchParams => {
      const p = new URLSearchParams()
      filtroLider.forEach((v) => p.append('lider', v))
      filtroTask.forEach((v) => p.append('task', v))
      filtroCi.forEach((v) => p.append('ci', v))
      filtroAsgrp.forEach((v) => p.append('asgrp', v))
      if (fechaDesde) p.append('fecha_fin_real_desde', fechaDesde)
      if (fechaHasta) p.append('fecha_fin_real_hasta', fechaHasta)
      if (extra) Object.entries(extra).forEach(([k, v]) => p.append(k, v))
      return p
    },
    [filtroLider, filtroTask, filtroCi, filtroAsgrp, fechaDesde, fechaHasta],
  )

  useEffect(() => {
    client
      .get<OpcionesDashboard>('/soporte/dashboard-opciones')
      .then(({ data }) => setOpciones(data))
      .catch((err) => setError(mensajeError(err)))
  }, [])

  // Recarga con debounce al cambiar cualquier filtro; descarta respuestas viejas
  useEffect(() => {
    const id = ++peticionAgregado.current
    setCargando(true)
    const temporizador = window.setTimeout(async () => {
      try {
        const { data } = await client.get<AgregadoDashboard>('/soporte/dashboard-agregado', {
          params: construirParams(),
        })
        if (id !== peticionAgregado.current) return
        setAgregado(data)
        setError('')
      } catch (err) {
        if (id !== peticionAgregado.current) return
        setError(mensajeError(err))
      } finally {
        if (id === peticionAgregado.current) setCargando(false)
      }
    }, 300)
    return () => window.clearTimeout(temporizador)
  }, [construirParams])

  function limpiarFiltros(): void {
    setFiltroLider(new Set())
    setFiltroTask(new Set())
    setFiltroCi(new Set())
    setFiltroAsgrp(new Set())
    setFechaDesde('')
    setFechaHasta('')
  }

  const lideres = agregado?.lideres ?? []
  const tasks = agregado?.tasks ?? []
  const asgrp = agregado?.asgrp ?? []
  const ci = agregado?.ci ?? []
  const totalWo = agregado?.total_wo ?? 0

  async function abrirDetalle(dimension: Dimension, valor?: string, cantidad?: number): Promise<void> {
    const id = ++peticionDetalle.current
    setDetalle({
      titulo: valor !== undefined ? `${ETIQUETAS[dimension]}: ${valor}` : `Detalle ${TITULOS[dimension]}`,
      subtitulo: cantidad !== undefined ? `${cantidad} WO` : `${totalWo} WO únicas`,
      cargando: true,
      error: '',
      filas: [],
    })
    try {
      const { data } = await client.get<RespuestaDetalle>('/soporte/dashboard-detalle', {
        params: construirParams(valor !== undefined ? { dimension, valor } : { dimension }),
      })
      if (id !== peticionDetalle.current) return
      setDetalle((previo) =>
        previo ? { ...previo, cargando: false, filas: data.wos, subtitulo: `${data.total} WO` } : previo,
      )
    } catch (err) {
      if (id !== peticionDetalle.current) return
      setDetalle((previo) => (previo ? { ...previo, cargando: false, error: mensajeError(err) } : previo))
    }
  }

  function cerrarDetalle(): void {
    peticionDetalle.current++
    setDetalle(null)
  }

  const anchoEjeAsgrp = Math.min(
    ANCHO_EJE_MAX,
    Math.max(ANCHO_EJE_MIN, Math.ceil(asgrp.reduce((m, g) => Math.max(m, g.nombre.length), 0) * PX_POR_CARACTER) + 16),
  )
  const altoAsgrp = Math.max(220, asgrp.length * 30 + 40)
  const barrasCi = ci.slice(0, MAX_BARRAS_CI)
  const altoCi = Math.max(220, barrasCi.length * 30 + 40)

  return (
    <>
      <EncabezadoPagina
        icono={<Icono nombre="grafico-barras" />}
        titulo="Dashboard de Soporte"
        descripcion="Work Orders de Solicitudes Fábrica por líder, task, ASGRP y CI"
      />

      <div className="pagina">
        <BarraFiltros className="mb-4">
          <FiltroDesplegable label="Líder" opciones={opciones.lideres} activos={filtroLider} setActivos={setFiltroLider} anchoPanel="260px" />
          <FiltroDesplegable label="Task" opciones={opciones.tasks} activos={filtroTask} setActivos={setFiltroTask} anchoPanel="260px" />
          <FiltroDesplegable label="CI" opciones={opciones.ci} activos={filtroCi} setActivos={setFiltroCi} anchoPanel="300px" />
          <FiltroDesplegable label="ASGRP" opciones={opciones.asgrp} activos={filtroAsgrp} setActivos={setFiltroAsgrp} anchoPanel="300px" />
          <Campo
            type="date"
            compacto
            etiqueta="End Assignment Task 30 desde"
            value={fechaDesde}
            max={fechaHasta || undefined}
            onChange={(e) => setFechaDesde(e.target.value)}
          />
          <Campo
            type="date"
            compacto
            etiqueta="End Assignment Task 30 hasta"
            value={fechaHasta}
            min={fechaDesde || undefined}
            onChange={(e) => setFechaHasta(e.target.value)}
          />
          <Boton variante="secundario" onClick={limpiarFiltros} disabled={!hayFiltros}>
            Limpiar filtros
          </Boton>
          {cargando && agregado && (
            <span className="text-xs text-slate-500" role="status">
              Actualizando…
            </span>
          )}
        </BarraFiltros>

        {error && (
          <Aviso tono="error" className="mb-4">
            {error}
          </Aviso>
        )}

        {cargando && !agregado ? (
          <p className="py-16 text-center text-sm text-slate-500" role="status">
            Cargando Work Orders…
          </p>
        ) : (
          <>
            <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Kpi rotulo="WO únicas" valor={totalWo.toLocaleString('es-CO')} nota="en la aplicación activa" acento={COLOR_GRAFICA.serie} />
              <Kpi rotulo="Líderes" valor={lideres.length} nota="con WO" acento={COLOR_GRAFICA.serie} />
              <Kpi rotulo="ASGRP" valor={asgrp.length} nota="grupos distintos" acento={COLOR_GRAFICA.serie} />
              <Kpi rotulo="CI" valor={ci.length} nota="distintos" acento={COLOR_GRAFICA.serie} />
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              <TarjetaTabla
                titulo={TITULOS.lider}
                descripcion={DESCRIPCIONES.lider}
                etiqueta={ETIQUETAS.lider}
                grupos={lideres}
                onAbrirGrupo={(g) => void abrirDetalle('lider', g.nombre, g.cantidad)}
                onAbrirTodo={() => void abrirDetalle('lider')}
              />
              <TarjetaTabla
                titulo={TITULOS.task}
                descripcion={DESCRIPCIONES.task}
                etiqueta={ETIQUETAS.task}
                grupos={tasks}
                onAbrirGrupo={(g) => void abrirDetalle('task', g.nombre, g.cantidad)}
                onAbrirTodo={() => void abrirDetalle('task')}
              />

              <ContenedorGrafica
                titulo={TITULOS.asgrp}
                descripcion={`${DESCRIPCIONES.asgrp} · ${asgrp.length} ASGRP. Clic en una barra para ver el detalle`}
                alto={altoAsgrp}
                altoMaximo={ALTO_MAXIMO_TARJETA}
                vacio={asgrp.length === 0}
                acciones={
                  <Boton tamano="sm" variante="secundario" onClick={() => void abrirDetalle('asgrp')} disabled={asgrp.length === 0}>
                    Ver detalle
                  </Boton>
                }
              >
                <BarChart data={asgrp} layout="vertical" margin={{ top: 4, right: 32, left: 4, bottom: 4 }}>
                  <CartesianGrid {...rejilla('vertical')} />
                  <XAxis type="number" {...ejeValor()} />
                  <YAxis type="category" dataKey="nombre" width={anchoEjeAsgrp} interval={0} {...ejeCategoria()} />
                  <Tooltip content={<TooltipGrafica sufijo=" WO" />} cursor={{ fill: '#f1f5f9' }} />
                  <Bar
                    dataKey="cantidad"
                    name="WO"
                    fill={COLOR_GRAFICA.serie}
                    radius={[0, 4, 4, 0]}
                    cursor="pointer"
                    onClick={(_barra, indice) => void abrirDetalle('asgrp', asgrp[indice].nombre, asgrp[indice].cantidad)}
                  >
                    <LabelList dataKey="cantidad" {...etiquetaBarra('right')} />
                  </Bar>
                </BarChart>
              </ContenedorGrafica>

              <ContenedorGrafica
                titulo={TITULOS.ci}
                descripcion={
                  ci.length > MAX_BARRAS_CI
                    ? `${DESCRIPCIONES.ci} · Top ${MAX_BARRAS_CI} de ${ci.length}. Clic en una barra para ver el detalle`
                    : `${DESCRIPCIONES.ci}. Clic en una barra para ver el detalle`
                }
                alto={altoCi}
                vacio={barrasCi.length === 0}
                acciones={
                  <Boton tamano="sm" variante="secundario" onClick={() => void abrirDetalle('ci')} disabled={ci.length === 0}>
                    Ver detalle
                  </Boton>
                }
              >
                <BarChart data={barrasCi} layout="vertical" margin={{ top: 4, right: 32, left: 4, bottom: 4 }}>
                  <CartesianGrid {...rejilla('vertical')} />
                  <XAxis type="number" {...ejeValor()} />
                  <YAxis
                    type="category"
                    dataKey="nombre"
                    width={150}
                    interval={0}
                    tickFormatter={(v: string) => recortar(v)}
                    {...ejeCategoria()}
                  />
                  <Tooltip content={<TooltipGrafica sufijo=" WO" />} cursor={{ fill: '#f1f5f9' }} />
                  <Bar
                    dataKey="cantidad"
                    name="WO"
                    fill={COLOR_GRAFICA.serie}
                    radius={[0, 4, 4, 0]}
                    cursor="pointer"
                    onClick={(_barra, indice) => void abrirDetalle('ci', barrasCi[indice].nombre, barrasCi[indice].cantidad)}
                  >
                    <LabelList dataKey="cantidad" {...etiquetaBarra('right')} />
                  </Bar>
                </BarChart>
              </ContenedorGrafica>
            </div>
          </>
        )}
      </div>

      <Modal
        abierto={detalle !== null}
        onCerrar={cerrarDetalle}
        titulo={detalle?.titulo ?? ''}
        subtitulo={detalle?.subtitulo}
        ancho="completo"
      >
        {detalle?.cargando && (
          <p className="py-12 text-center text-sm text-slate-500" role="status">
            Cargando detalle…
          </p>
        )}
        {detalle && !detalle.cargando && detalle.error && <Aviso tono="error">{detalle.error}</Aviso>}
        {detalle && !detalle.cargando && !detalle.error && (
          <TablaScroll>
            <table className="tabla">
              <thead>
                <tr>
                  <th>Work Order ID</th>
                  <th>CI</th>
                  <th>ASGRP</th>
                  <th>Líder</th>
                  <th>Status WO</th>
                  <th>Task</th>
                </tr>
              </thead>
              <tbody>
                {detalle.filas.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center text-slate-400">
                      Sin Work Orders
                    </td>
                  </tr>
                )}
                {detalle.filas.map((fila, i) => (
                  <tr key={`${fila.wo}-${i}`}>
                    <td className="font-mono">{fila.wo}</td>
                    <td>{fila.ci || '—'}</td>
                    <td>{fila.asgrp || '—'}</td>
                    <td>{fila.lider || '—'}</td>
                    <td>{fila.status || '—'}</td>
                    <td>{fila.task || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TablaScroll>
        )}
      </Modal>
    </>
  )
}
