// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, LabelList, Tooltip, XAxis, YAxis } from 'recharts'
import client from '../api/client'
import { mensajeError } from '../api/hooks'
import Modal from '../components/Modal'
import { Aviso, Boton, EncabezadoPagina, Icono, Kpi, TablaScroll } from '../components/ui'
import {
  COLOR_GRAFICA,
  ContenedorGrafica,
  TooltipGrafica,
  ejeCategoria,
  ejeValor,
  etiquetaBarra,
  rejilla,
} from '../components/ui/graficas'
import type { ListadoPaginadoResponse } from './solicitudes-fabrica/tiposSolicitudes'

const SIN_DATO = '(Sin dato)'
const SIN_TASK = '(Sin task)'
const MAX_BARRAS = 15
const CAMPOS_TASK_NOMBRE = ['Task Name 10', 'Task Name 20', 'Task Name 30']

interface FilaWO {
  id: string
  ci: string
  asgrp: string
  lider: string
  status: string
  tasks: string[]
}

type Dimension = 'lider' | 'task' | 'asgrp' | 'ci'

interface DefinicionGrafica {
  dimension: Dimension
  titulo: string
  descripcion: string
  etiqueta: string
}

const GRAFICAS: DefinicionGrafica[] = [
  { dimension: 'lider', titulo: 'WO por Líder', descripcion: 'Work Orders únicas por líder', etiqueta: 'Líder' },
  {
    dimension: 'task',
    titulo: 'WO por Task',
    descripcion: 'Una WO cuenta una vez por cada Task Name (10/20/30) no vacío',
    etiqueta: 'Task',
  },
  { dimension: 'asgrp', titulo: 'WO por ASGRP', descripcion: 'Work Orders únicas por grupo asignado', etiqueta: 'ASGRP' },
  { dimension: 'ci', titulo: 'WO por CI', descripcion: 'Work Orders únicas por Configuration Item', etiqueta: 'CI' },
]

interface Grupo {
  nombre: string
  cantidad: number
  filas: FilaWO[]
}

interface DetalleAbierto {
  titulo: string
  subtitulo: string
  /** Filas con la categoría a la que pertenecen (útil en el detalle completo). */
  filas: Array<{ fila: FilaWO; categoria: string }>
  mostrarCategoria: boolean
}

function limpiar(valor: string | undefined | null): string {
  return (valor ?? '').trim()
}

/** Valores de la WO para una dimensión (la de Task puede tener varios). */
function valoresDe(fila: FilaWO, dimension: Dimension): string[] {
  switch (dimension) {
    case 'lider':
      return [fila.lider || SIN_DATO]
    case 'asgrp':
      return [fila.asgrp || SIN_DATO]
    case 'ci':
      return [fila.ci || SIN_DATO]
    case 'task':
      return fila.tasks.length > 0 ? fila.tasks : [SIN_TASK]
  }
}

function agrupar(filas: FilaWO[], dimension: Dimension): Grupo[] {
  const mapa = new Map<string, FilaWO[]>()
  for (const fila of filas) {
    for (const valor of valoresDe(fila, dimension)) {
      const lista = mapa.get(valor)
      if (lista) lista.push(fila)
      else mapa.set(valor, [fila])
    }
  }
  return Array.from(mapa, ([nombre, lista]) => ({ nombre, cantidad: lista.length, filas: lista })).sort(
    (a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, 'es'),
  )
}

function recortar(texto: string, max = 22): string {
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto
}

export default function DashboardSoporte() {
  const [respuesta, setRespuesta] = useState<ListadoPaginadoResponse | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [detalle, setDetalle] = useState<DetalleAbierto | null>(null)

  const recargar = useCallback(async (): Promise<void> => {
    setCargando(true)
    setError('')
    try {
      const { data } = await client.get<ListadoPaginadoResponse>('/soporte/solicitudes-fabrica')
      setRespuesta(data)
    } catch (err) {
      setError(mensajeError(err))
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void recargar()
  }, [recargar])

  // Una fila por Work Order ID (si se repite, se conserva la primera).
  const filas = useMemo<FilaWO[]>(() => {
    const vistos = new Map<string, FilaWO>()
    for (const registro of respuesta?.registros ?? []) {
      const datos = registro.datos ?? {}
      const id = limpiar(datos['Work Order ID'])
      if (!id || vistos.has(id)) continue
      const tasks = Array.from(new Set(CAMPOS_TASK_NOMBRE.map((campo) => limpiar(datos[campo])).filter(Boolean)))
      vistos.set(id, {
        id,
        ci: limpiar(datos['CI']),
        asgrp: limpiar(datos['ASGRP']),
        lider: limpiar(registro.lider) || limpiar(datos['Lider']),
        status: limpiar(datos['Status WO']),
        tasks,
      })
    }
    return Array.from(vistos.values())
  }, [respuesta])

  const grupos = useMemo(
    () => Object.fromEntries(GRAFICAS.map((g) => [g.dimension, agrupar(filas, g.dimension)])) as Record<Dimension, Grupo[]>,
    [filas],
  )

  function abrirGrupo(def: DefinicionGrafica, grupo: Grupo): void {
    setDetalle({
      titulo: `${def.etiqueta}: ${grupo.nombre}`,
      subtitulo: `${grupo.cantidad} WO`,
      filas: grupo.filas.map((fila) => ({ fila, categoria: grupo.nombre })),
      mostrarCategoria: false,
    })
  }

  function abrirTodo(def: DefinicionGrafica): void {
    setDetalle({
      titulo: `Detalle ${def.titulo}`,
      subtitulo: `${filas.length} WO únicas`,
      filas: grupos[def.dimension].flatMap((g) => g.filas.map((fila) => ({ fila, categoria: g.nombre }))),
      mostrarCategoria: true,
    })
  }

  return (
    <>
      <EncabezadoPagina
        icono={<Icono nombre="grafico-barras" />}
        titulo="Dashboard de Soporte"
        descripcion="Work Orders de Solicitudes Fábrica por líder, task, ASGRP y CI"
        acciones={
          <Boton variante="secundario" onClick={() => void recargar()} disabled={cargando}>
            {cargando ? 'Cargando…' : 'Actualizar'}
          </Boton>
        }
      />

      <div className="pagina">
        {error && (
          <Aviso tono="error" className="mb-4">
            {error}
          </Aviso>
        )}

        {cargando && !respuesta ? (
          <p className="py-16 text-center text-sm text-slate-500" role="status">
            Cargando Work Orders…
          </p>
        ) : (
          <>
            <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Kpi rotulo="WO únicas" valor={filas.length.toLocaleString('es-CO')} nota="en la aplicación activa" acento={COLOR_GRAFICA.serie} />
              <Kpi rotulo="Líderes" valor={grupos.lider.length} nota="con WO" acento={COLOR_GRAFICA.serie} />
              <Kpi rotulo="ASGRP" valor={grupos.asgrp.length} nota="grupos distintos" acento={COLOR_GRAFICA.serie} />
              <Kpi rotulo="CI" valor={grupos.ci.length} nota="distintos" acento={COLOR_GRAFICA.serie} />
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              {GRAFICAS.map((def) => {
                const todos = grupos[def.dimension]
                const visibles = todos.slice(0, MAX_BARRAS)
                const alto = Math.max(220, visibles.length * 30 + 40)
                return (
                  <ContenedorGrafica
                    key={def.dimension}
                    titulo={def.titulo}
                    descripcion={
                      todos.length > MAX_BARRAS
                        ? `${def.descripcion} · Top ${MAX_BARRAS} de ${todos.length}. Clic en una barra para ver el detalle`
                        : `${def.descripcion}. Clic en una barra para ver el detalle`
                    }
                    alto={alto}
                    vacio={visibles.length === 0}
                    acciones={
                      <Boton tamano="sm" variante="secundario" onClick={() => abrirTodo(def)} disabled={filas.length === 0}>
                        Ver detalle
                      </Boton>
                    }
                  >
                    <BarChart data={visibles} layout="vertical" margin={{ top: 4, right: 32, left: 4, bottom: 4 }}>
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
                        onClick={(_barra, indice) => abrirGrupo(def, visibles[indice])}
                      >
                        <LabelList dataKey="cantidad" {...etiquetaBarra('right')} />
                      </Bar>
                    </BarChart>
                  </ContenedorGrafica>
                )
              })}
            </div>
          </>
        )}
      </div>

      <Modal
        abierto={detalle !== null}
        onCerrar={() => setDetalle(null)}
        titulo={detalle?.titulo ?? ''}
        subtitulo={detalle?.subtitulo}
        ancho="completo"
      >
        {detalle && (
          <TablaScroll>
            <table className="tabla">
              <thead>
                <tr>
                  {detalle.mostrarCategoria && <th>Categoría</th>}
                  <th>Work Order ID</th>
                  <th>CI</th>
                  <th>ASGRP</th>
                  <th>Líder</th>
                  <th>Status WO</th>
                  <th>Task</th>
                </tr>
              </thead>
              <tbody>
                {detalle.filas.map(({ fila, categoria }, i) => (
                  <tr key={`${categoria}-${fila.id}-${i}`}>
                    {detalle.mostrarCategoria && <td>{categoria}</td>}
                    <td className="font-mono">{fila.id}</td>
                    <td>{fila.ci || '—'}</td>
                    <td>{fila.asgrp || '—'}</td>
                    <td>{fila.lider || '—'}</td>
                    <td>{fila.status || '—'}</td>
                    <td>{fila.tasks.length > 0 ? fila.tasks.join(' · ') : '—'}</td>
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
