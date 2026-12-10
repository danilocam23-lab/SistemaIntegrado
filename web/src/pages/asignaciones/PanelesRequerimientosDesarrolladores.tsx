// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Aviso, Boton, Chip, Icono, Tarjeta, TablaScroll } from '../../components/ui'
import { formatearHorasAprox } from './carga'
import type {
  CifrasGanancia, FilaDesarrollador, FilaGananciaRequerimiento, PersonaDashboard, RequerimientoConPersonas,
} from './calculoDesarrolladores'

/* ── Carga por desarrollador ──────────────────────────────────── */

const formatearHoras = (horas: number) => formatearHorasAprox(horas)

export function TablaCargaDesarrolladores({ filas, mesNombre }: { filas: FilaDesarrollador[]; mesNombre: string }) {
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set())
  const alternar = (id: string) => setAbiertas((previas) => {
    const siguientes = new Set(previas)
    if (!siguientes.delete(id)) siguientes.add(id)
    return siguientes
  })
  const total = filas.reduce((s, f) => s + f.horas, 0)
  return (
    <Tarjeta className="min-w-0 space-y-3">
      <h3 className="titulo-seccion">Carga por desarrollador</h3>
      <p className="text-sm text-slate-600">
        Horas completadas en Azure DevOps en {mesNombre} por persona (cruce por correo). Incluye todas las tareas de
        Azure del mes, con y sin Feature. Despliega una fila para ver el detalle por Feature o requerimiento.
      </p>
      <TablaScroll>
        <table className="tabla">
          <thead>
            <tr>
              <th>Desarrollador</th>
              <th className="text-right">Horas Azure del mes</th>
              <th className="text-right">Tareas</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => {
              const abierta = abiertas.has(f.persona.id)
              return [
                <tr key={f.persona.id}>
                  <td>
                    <Boton
                      variante="fantasma" tamano="sm"
                      data-analytics-id="dashboard_desarrolladores.desplegar_persona"
                      aria-expanded={abierta}
                      aria-label={`${abierta ? 'Contraer' : 'Desplegar'} detalle de ${f.persona.nombre}`}
                      icono={<Icono nombre={abierta ? 'chevron-abajo' : 'chevron-derecha'} />}
                      onClick={() => alternar(f.persona.id)}
                    >
                      {f.persona.nombre}
                    </Boton>
                    {!f.persona.email && <span className="ml-2 text-xs text-slate-500">sin correo</span>}
                  </td>
                  <td className="text-right">{f.persona.email ? formatearHoras(f.horas) : '—'}</td>
                  <td className="text-right">{f.persona.email ? f.items : '—'}</td>
                </tr>,
                abierta && (
                  <tr key={`${f.persona.id}-detalle`}>
                    <td colSpan={3}>
                      {f.filas.length === 0 ? (
                        <p className="text-sm text-slate-600">Sin horas registradas en Azure en {mesNombre}.</p>
                      ) : (
                        <TablaScroll>
                          <table className="tabla">
                            <thead>
                              <tr>
                                <th>Código SC</th>
                                <th>Requerimiento</th>
                                <th className="text-right">Horas Azure del mes</th>
                                <th className="text-right">Tareas</th>
                              </tr>
                            </thead>
                            <tbody>
                              {f.filas.map((r) => (
                                <tr key={r.clave}>
                                  <td>{r.codigoSc || '—'}</td>
                                  <td>{r.tipo === 'requerimiento' ? r.requerimiento : r.descripcion}</td>
                                  <td className="text-right">{formatearHoras(r.horas)}</td>
                                  <td className="text-right">{r.items}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="font-semibold">
                                <td colSpan={2}>Total</td>
                                <td className="text-right">{formatearHoras(f.horas)}</td>
                                <td className="text-right">{f.items}</td>
                              </tr>
                            </tfoot>
                          </table>
                        </TablaScroll>
                      )}
                    </td>
                  </tr>
                ),
              ]
            })}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td>Total · {filas.length} persona{filas.length === 1 ? '' : 's'}</td>
              <td className="text-right">{formatearHoras(total)}</td>
              <td className="text-right">{filas.reduce((s, f) => s + f.items, 0)}</td>
            </tr>
          </tfoot>
        </table>
      </TablaScroll>
    </Tarjeta>
  )
}

/* ── Ganancia por requerimiento ───────────────────────────────── */

function ChipGanancia({ fila }: { fila: CifrasGanancia }) {
  if (fila.diferencia > 0) return <Chip tono="exito">Con ganancia</Chip>
  return <Chip tono={fila.diferencia < 0 ? 'error' : 'alerta'}>Sin ganancia</Chip>
}

export function TablaGananciaRequerimientos({
  filas, total, mesNombre,
}: {
  filas: FilaGananciaRequerimiento[]
  total: CifrasGanancia
  mesNombre: string
}) {
  return (
    <Tarjeta className="min-w-0 space-y-3">
      <h3 className="titulo-seccion">Ganancia por requerimiento</h3>
      <p className="text-sm text-slate-600">
        Requerimientos activos con asignación vigente en {mesNombre}. Horas metodología = horas estimadas × 90 %; horas
        Azure = completed_work acumulado (todos los meses y personas) de la Feature vinculada. Diferencia = metodología −
        Azure.
      </p>
      {filas.length === 0 ? (
        <Aviso>No hay requerimientos activos para mostrar.</Aviso>
      ) : (
        <TablaScroll>
          <table className="tabla">
            <thead>
              <tr>
                <th>Código SC</th>
                <th>Requerimiento</th>
                <th>ID Azure</th>
                <th className="text-right">Horas estimadas</th>
                <th className="text-right">Horas metodología</th>
                <th className="text-right">Horas Azure</th>
                <th className="text-right">Diferencia</th>
                <th>Ganancia</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id}>
                  <td>{f.codigoSc || '—'}</td>
                  <td>{f.codigoReq}{f.nombre ? ` · ${f.nombre}` : ''}</td>
                  <td>{f.idAzure ?? '—'}</td>
                  <td className="text-right">{formatearHoras(f.estimadas)}</td>
                  <td className="text-right">{formatearHoras(f.metodologia)}</td>
                  <td className="text-right">{formatearHoras(f.azure)}</td>
                  <td className="text-right">{formatearHoras(f.diferencia)}</td>
                  <td><ChipGanancia fila={f} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={3}>Total · {filas.length} requerimiento{filas.length === 1 ? '' : 's'}</td>
                <td className="text-right">{formatearHoras(total.estimadas)}</td>
                <td className="text-right">{formatearHoras(total.metodologia)}</td>
                <td className="text-right">{formatearHoras(total.azure)}</td>
                <td className="text-right">{formatearHoras(total.diferencia)}</td>
                <td><ChipGanancia fila={total} /></td>
              </tr>
            </tfoot>
          </table>
        </TablaScroll>
      )}
    </Tarjeta>
  )
}

/* ── Personas sin horas en Azure ──────────────────────────────── */

export function ListaSinHorasAzure({ personas, mesNombre }: { personas: PersonaDashboard[]; mesNombre: string }) {
  return (
    <Tarjeta className="min-w-0 space-y-3">
      <h3 className="titulo-seccion">Personas sin horas en Azure</h3>
      {personas.length === 0 ? (
        <Aviso tono="exito">Todas las personas filtradas tienen horas trabajadas en Azure en {mesNombre}.</Aviso>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            {personas.length} persona{personas.length === 1 ? '' : 's'} sin horas completadas en Azure DevOps en {mesNombre}
            (sin correo que coincida en Azure o sin horas registradas).
          </p>
          <ul className="flex flex-wrap gap-2">
            {personas.map((p) => (
              <li key={p.id}><Chip tono="alerta" title={p.email || 'Sin correo'}>{p.nombre}</Chip></li>
            ))}
          </ul>
        </>
      )}
    </Tarjeta>
  )
}

/* ── Requerimientos sin Feature de Azure ──────────────────────── */

export function ListaSinFeature({
  requerimientos, puedeVerRequerimientos,
}: {
  requerimientos: RequerimientoConPersonas[]
  puedeVerRequerimientos: boolean
}) {
  return (
    <Tarjeta className="min-w-0 space-y-3">
      <h3 className="titulo-seccion">Requerimientos sin Feature de Azure</h3>
      {requerimientos.length === 0 ? (
        <Aviso tono="exito">Todos los requerimientos con asignación vigente tienen Feature vinculada.</Aviso>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            {requerimientos.length} requerimiento{requerimientos.length === 1 ? '' : 's'} sin horas de Azure por no tener
            Feature vinculada; aportan 0 horas Azure a la tabla de ganancia por requerimiento.
          </p>
          <ul className="flex flex-wrap gap-2">
            {requerimientos.map((r) => (
              <li key={r.id}>
                {puedeVerRequerimientos && r.requerimiento ? (
                  <Link
                    to={`/requerimientos/${encodeURIComponent(r.id)}`}
                    data-analytics-id="dashboard_desarrolladores.requerimiento"
                    aria-label={`Abrir requerimiento ${r.etiqueta}`}
                  >
                    <Chip tono="alerta" title={r.nombre || undefined}>{r.etiqueta} · {r.personas} pers.</Chip>
                  </Link>
                ) : (
                  <Chip tono="alerta" title={r.nombre || undefined}>{r.etiqueta} · {r.personas} pers.</Chip>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Tarjeta>
  )
}
