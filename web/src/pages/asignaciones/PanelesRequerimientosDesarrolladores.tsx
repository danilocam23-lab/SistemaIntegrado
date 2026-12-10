// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Aviso, Boton, Chip, Icono, TablaScroll } from '../../components/ui'
import { formatearHorasAprox } from './carga'
import { exportarCargaDesarrolladoresExcel } from './exportarCargaDesarrolladores'
import ModalTareasPersona from './ModalTareasPersona'
import type { SolicitudModalTareas } from './ModalTareasPersona'
import type {
  CifrasGanancia, FilaDesarrollador, FilaGananciaRequerimiento, HorasFeaturePersona, PersonaDashboard,
  RequerimientoConPersonas,
} from './calculoDesarrolladores'

/** Tarjeta con cabecera (título + subtítulo corto) y cuerpo, como las tablas de DashboardSoporte. */
function TarjetaPanel({ titulo, descripcion, children }: { titulo: string; descripcion?: string; children: ReactNode }) {
  return (
    <div className="tarjeta min-w-0">
      <div className="tarjeta-encabezado">
        <div className="min-w-0">
          <h3 className="titulo-seccion">{titulo}</h3>
          {descripcion && <p className="subtitulo-pagina">{descripcion}</p>}
        </div>
      </div>
      <div className="tarjeta-pad">{children}</div>
    </div>
  )
}

/* ── Carga por desarrollador ──────────────────────────────────── */

const formatearHoras = (horas: number) => formatearHorasAprox(horas)

/** Capacidad del mes completo (uniforme: días hábiles × 8; solo referencia); 0 si la persona no tiene carga. */
const capacidadMes = (f: FilaDesarrollador) => f.persona.carga?.capacidad_base_mes ?? 0

/** Capacidad proporcional a los días hábiles transcurridos hasta hoy; 0 si no hay dato. */
const capacidadAHoy = (f: FilaDesarrollador) => f.persona.carga?.capacidad_horas_a_hoy ?? 0

/** Horas Azure del mes − capacidad a hoy; `null` si no hay capacidad a hoy (o la persona no tiene correo). */
function diferenciaCapacidad(f: FilaDesarrollador): number | null {
  const capacidad = capacidadAHoy(f)
  return capacidad > 0 && f.persona.email ? f.horas - capacidad : null
}

function ChipDiferenciaCapacidad({ diferencia }: { diferencia: number | null }) {
  if (diferencia === null) return <>—</>
  const positivo = diferencia > 0
  const negativo = diferencia < 0
  return (
    <Chip tono={positivo ? 'exito' : negativo ? 'error' : 'neutro'}>
      {`${positivo ? '+' : ''}${formatearHoras(diferencia)}`}
      <span className="sr-only">
        {positivo ? ' (Azure supera la capacidad a hoy)' : negativo ? ' (Azure por debajo de la capacidad a hoy)' : ' (igual a la capacidad a hoy)'}
      </span>
    </Chip>
  )
}

/** Mayor a menor por Azure − capacidad; sin capacidad (null) al final; a igualdad, más WO vencidas primero y luego nombre. */
function ordenarPorDiferencia(filas: FilaDesarrollador[]): FilaDesarrollador[] {
  return filas.slice().sort((a, b) => {
    const da = diferenciaCapacidad(a)
    const db = diferenciaCapacidad(b)
    if (da === null && db !== null) return 1
    if (da !== null && db === null) return -1
    if (da !== null && db !== null && da !== db) return db - da
    const wa = a.persona.carga?.wo_vencidas ?? 0
    const wb = b.persona.carga?.wo_vencidas ?? 0
    if (wa !== wb) return wb - wa
    return a.persona.nombre.localeCompare(b.persona.nombre, 'es')
  })
}

/** 'yyyy-mm-dd' → 'dd/mm/aaaa' (o 'dd/mm' si `corta`). */
function fechaDesvinculacion(iso: string, corta = false): string {
  const [anio, mes, dia] = iso.slice(0, 10).split('-')
  return corta ? `${dia}/${mes}` : `${dia}/${mes}/${anio}`
}

/** Número de tareas; si es > 0 es un botón (estilo enlace) que abre el detalle. */
function CeldaTareas({ items, alAbrir }: { items: number; alAbrir: () => void }) {
  if (items <= 0) return <>{items}</>
  return (
    <button
      type="button" className="enlace-accion" onClick={alAbrir}
      data-analytics-id="dashboard_desarrolladores.ver_tareas"
      aria-label={`Ver detalle de ${items} tarea${items === 1 ? '' : 's'}`}
    >
      {items}
    </button>
  )
}

export function TablaCargaDesarrolladores({
  filas, mes, mesNombre,
}: {
  filas: FilaDesarrollador[]
  /** 'YYYY-MM' del mes elegido (para consultar el detalle de tareas). */
  mes: string
  mesNombre: string
}) {
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set())
  const [solicitudTareas, setSolicitudTareas] = useState<SolicitudModalTareas | null>(null)
  const alternar = (id: string) => setAbiertas((previas) => {
    const siguientes = new Set(previas)
    if (!siguientes.delete(id)) siguientes.add(id)
    return siguientes
  })
  const verTareasPersona = (f: FilaDesarrollador) =>
    setSolicitudTareas({ mes, email: f.persona.email, nombre: f.persona.nombre, mesNombre })
  const verTareasFila = (f: FilaDesarrollador, r: HorasFeaturePersona) =>
    setSolicitudTareas({
      mes, email: f.persona.email, nombre: f.persona.nombre, mesNombre,
      ...(r.featureId !== null ? { featureId: r.featureId } : { sinFeature: true }),
      detalle: [r.codigoSc, r.tipo === 'requerimiento' ? r.requerimiento : r.descripcion].filter(Boolean).join(' · '),
    })
  const total = filas.reduce((s, f) => s + f.horas, 0)
  const totalItems = filas.reduce((s, f) => s + f.items, 0)
  const totalCapacidad = filas.reduce((s, f) => s + capacidadMes(f), 0)
  const totalCapacidadAHoy = filas.reduce((s, f) => s + capacidadAHoy(f), 0)
  // Solo cuentan en la diferencia las personas con capacidad a hoy.
  const totalDiferencia = filas.reduce((s, f) => s + (diferenciaCapacidad(f) ?? 0), 0)
  const totalWoVencidas = filas.reduce((s, f) => s + (f.persona.carga?.wo_vencidas ?? 0), 0)
  const exportarExcel = () => exportarCargaDesarrolladoresExcel(
    ordenarPorDiferencia(filas).map((f) => ({ fila: f, capacidadMes: capacidadMes(f), capacidadAHoy: capacidadAHoy(f), diferencia: diferenciaCapacidad(f) })),
    mes,
  )
  return (
    <TarjetaPanel
      titulo="Carga por desarrollador"
      descripcion={`Horas completadas en Azure DevOps en ${mesNombre} por persona (cruce por correo), con y sin Feature. Despliega una fila para ver el detalle`}
    >
      <div className="mb-3 flex justify-end">
        <Boton
          variante="secundario" tamano="sm"
          data-analytics-id="dashboard_desarrolladores.exportar"
          onClick={exportarExcel}
          disabled={filas.length === 0}
          title="Exporta a Excel la tabla con los filtros actuales (hojas Carga y Detalle)"
        >
          Exportar a Excel
        </Boton>
      </div>
      <TablaScroll>
        <table className="tabla">
          <thead>
            <tr>
              <th>Desarrollador</th>
              <th className="text-right">Tareas</th>
              <th className="text-right">Horas Azure del mes</th>
              <th
                className="text-right"
                title="Capacidad del mes completo: días hábiles × 8 del calendario, igual para todas las personas (solo referencia). Las vacaciones y calamidades ya vienen como tareas en Azure y suman en las horas del mes."
              >
                Capacidad del mes (h)
              </th>
              <th
                className="text-right"
                title="Días hábiles transcurridos hasta hoy × 8 (igual para todos; en personas desvinculadas se corta en la fecha de salida). Es la base de la diferencia."
              >
                Capacidad a hoy (h)
              </th>
              <th
                className="text-right"
                title="Horas Azure del mes − capacidad a hoy (proporcional a los días hábiles transcurridos; el mes completo es solo referencia). Positivo (verde) = Azure supera la capacidad; negativo (rojo) = por debajo. Ordenado de mayor a menor; a igualdad (o sin diferencia), más WO vencidas primero y luego por nombre."
              >
                Azure − capacidad (h)
              </th>
              <th className="text-right" title="WO con fecha programada de fin vencida asignadas a la persona.">
                WO vencidas
              </th>
            </tr>
          </thead>
          <tbody>
            {ordenarPorDiferencia(filas).map((f) => {
              const abierta = abiertas.has(f.persona.id)
              const capacidad = capacidadMes(f)
              const capacidadHoy = capacidadAHoy(f)
              const diferencia = diferenciaCapacidad(f)
              const woVencidas = f.persona.carga?.wo_vencidas ?? 0
              return [
                <tr key={f.persona.id} className={woVencidas > 0 ? 'bg-red-50/60' : undefined}>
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
                    {f.persona.carga?.desvinculada_el && (
                      <Chip
                        tono="alerta" className="ml-2"
                        title={`Dejó el equipo el ${fechaDesvinculacion(f.persona.carga.desvinculada_el)}; la capacidad a hoy se corta en esa fecha`}
                      >
                        Desvinculado {fechaDesvinculacion(f.persona.carga.desvinculada_el, true)}
                      </Chip>
                    )}
                    {!f.persona.email && <span className="ml-2 text-xs text-slate-500">sin correo</span>}
                    {capacidad > 0 && (
                      <span className="ml-1 text-sm text-slate-500" title="Capacidad del mes (días hábiles × 8 del calendario; igual para todos)">
                        ({formatearHoras(capacidad)} h)
                      </span>
                    )}
                  </td>
                  <td className="text-right">
                    {f.persona.email ? <CeldaTareas items={f.items} alAbrir={() => verTareasPersona(f)} /> : '—'}
                  </td>
                  <td className="text-right">{f.persona.email ? formatearHoras(f.horas) : '—'}</td>
                  <td className="text-right">{capacidad > 0 ? formatearHoras(capacidad) : '—'}</td>
                  <td className="text-right">{capacidadHoy > 0 ? formatearHoras(capacidadHoy) : '—'}</td>
                  <td className="text-right"><ChipDiferenciaCapacidad diferencia={diferencia} /></td>
                  <td className="text-right">
                    {woVencidas > 0 ? (
                      <Chip tono="error">
                        {woVencidas}
                        <span className="sr-only"> WO vencida{woVencidas === 1 ? '' : 's'}</span>
                      </Chip>
                    ) : '0'}
                  </td>
                </tr>,
                abierta && (
                  <tr key={`${f.persona.id}-detalle`}>
                    <td colSpan={7}>
                      {f.filas.length === 0 ? (
                        <p className="text-sm text-slate-600">Sin horas registradas en Azure en {mesNombre}.</p>
                      ) : (
                        <TablaScroll>
                          <table className="tabla">
                            <thead>
                              <tr>
                                <th>Código SC</th>
                                <th>Requerimiento</th>
                                <th className="text-right">Tareas</th>
                                <th className="text-right">Horas Azure del mes</th>
                              </tr>
                            </thead>
                            <tbody>
                              {f.filas.map((r) => (
                                <tr key={r.clave}>
                                  <td>{r.codigoSc || '—'}</td>
                                  <td>{r.tipo === 'requerimiento' ? r.requerimiento : r.descripcion}</td>
                                  <td className="text-right">
                                    <CeldaTareas items={r.items} alAbrir={() => verTareasFila(f, r)} />
                                  </td>
                                  <td className="text-right">{formatearHoras(r.horas)}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="font-semibold">
                                <td colSpan={2}>Total</td>
                                <td className="text-right">{f.items}</td>
                                <td className="text-right">{formatearHoras(f.horas)}</td>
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
              <td className="text-right">{totalItems}</td>
              <td className="text-right">{formatearHoras(total)}</td>
              <td className="text-right">{totalCapacidad > 0 ? formatearHoras(totalCapacidad) : '—'}</td>
              <td className="text-right">{totalCapacidadAHoy > 0 ? formatearHoras(totalCapacidadAHoy) : '—'}</td>
              <td className="text-right">
                <ChipDiferenciaCapacidad diferencia={totalCapacidadAHoy > 0 ? totalDiferencia : null} />
              </td>
              <td className="text-right">{totalWoVencidas}</td>
            </tr>
          </tfoot>
        </table>
      </TablaScroll>
      <ModalTareasPersona solicitud={solicitudTareas} onCerrar={() => setSolicitudTareas(null)} />
    </TarjetaPanel>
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
    <TarjetaPanel
      titulo="Ganancia por requerimiento"
      descripcion={`Asignación vigente en ${mesNombre}. Metodología = estimadas × 90 %; Azure = completed_work acumulado de la Feature; diferencia = metodología − Azure`}
    >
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
    </TarjetaPanel>
  )
}

/* ── Personas sin horas en Azure ──────────────────────────────── */

export function ListaSinHorasAzure({ personas, mesNombre }: { personas: PersonaDashboard[]; mesNombre: string }) {
  return (
    <TarjetaPanel
      titulo="Personas sin horas en Azure"
      descripcion={personas.length === 0 ? undefined : `${personas.length} sin horas completadas en ${mesNombre} (o sin correo coincidente)`}
    >
      {personas.length === 0 ? (
        <Aviso tono="exito">Todas las personas filtradas tienen horas trabajadas en Azure en {mesNombre}.</Aviso>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {personas.map((p) => (
            <li key={p.id}><Chip tono="alerta" title={p.email || 'Sin correo'}>{p.nombre}</Chip></li>
          ))}
        </ul>
      )}
    </TarjetaPanel>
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
    <TarjetaPanel
      titulo="Requerimientos sin Feature de Azure"
      descripcion={requerimientos.length === 0 ? undefined : `${requerimientos.length} sin Feature vinculada; aportan 0 horas Azure a la ganancia`}
    >
      {requerimientos.length === 0 ? (
        <Aviso tono="exito">Todos los requerimientos con asignación vigente tienen Feature vinculada.</Aviso>
      ) : (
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
      )}
    </TarjetaPanel>
  )
}
