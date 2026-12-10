// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Link } from 'react-router-dom'
import { Aviso, Chip, Tarjeta, TablaScroll } from '../../components/ui'
import { formatearHorasAprox } from './carga'
import type { FilaGananciaActa, PersonaDashboard, RequerimientoConPersonas } from './calculoDesarrolladores'

/* ── Ganancia por acta ────────────────────────────────────────── */

const formatearHoras = (horas: number) => formatearHorasAprox(horas)

function ChipGanancia({ fila }: { fila: FilaGananciaActa }) {
  if (fila.diferencia > 0) return <Chip tono="exito">Con ganancia</Chip>
  return <Chip tono={fila.diferencia < 0 ? 'error' : 'alerta'}>Sin ganancia</Chip>
}

export function TablaGananciaActas({
  filas, total, mesNombre,
}: {
  filas: FilaGananciaActa[]
  total: FilaGananciaActa
  mesNombre: string
}) {
  return (
    <Tarjeta className="min-w-0 space-y-3">
      <h3 className="titulo-seccion">Ganancia por acta</h3>
      <p className="text-sm text-slate-600">
        Actas de los requerimientos activos de {mesNombre}. Horas metodología = horas estimadas × 90 %; horas Azure =
        completed_work acumulado (todos los meses y personas) de las Features de sus requerimientos. Diferencia =
        metodología − Azure.
      </p>
      {filas.length === 0 ? (
        <Aviso>No hay requerimientos activos con acta para mostrar.</Aviso>
      ) : (
        <TablaScroll>
          <table className="tabla">
            <thead>
              <tr>
                <th>Acta</th>
                <th className="text-right">Horas estimadas</th>
                <th className="text-right">Horas metodología</th>
                <th className="text-right">Horas Azure</th>
                <th className="text-right">Diferencia</th>
                <th>Ganancia</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.acta}>
                  <td>{f.acta} <span className="text-xs text-slate-500">· {f.requerimientos} req.</span></td>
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
                <td>{total.acta} <span className="text-xs font-normal text-slate-500">· {total.requerimientos} req.</span></td>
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
            (sin correo que coincida, sin Feature vinculada o sin horas registradas).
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
            Feature vinculada; aportan 0 horas Azure a la tabla de ganancia por acta.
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
