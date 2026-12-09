// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Link } from 'react-router-dom'
import { Chip, TablaScroll } from '../../components/ui'
import { formatearHorasAprox } from './carga'
import type { WoCargaEquipo, WoPersona } from './tipos'

interface Props {
  /** Lista local de la persona (`wo-por-persona`): fallback y fuente de Prioridad y Descripción. */
  wos: WoPersona[]
  /** WO de la persona según `GET /asignaciones/carga`; `null` = sin dato (se usa `wos`). */
  woServidor?: WoCargaEquipo[] | null
}

const fecha = (valor: string | null | undefined) => (valor ? valor.slice(0, 10) : '—')

function EnlaceWo({ woId }: { woId: string }) {
  if (!woId) return <>—</>
  return (
    <Link to={`/soporte/solicitudes-fabrica?wo=${encodeURIComponent(woId)}`} className="enlace-accion">
      {woId}
    </Link>
  )
}

/** Chips de vigencia y de aporte a la carga de una WO del servidor. */
function ChipsWo({ wo }: { wo: WoCargaEquipo }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {wo.vencida && (
        <Chip tono="error" title="Fecha programada de fin vencida">
          Vencida ({wo.dias_vencida}d)
        </Chip>
      )}
      {wo.cuenta ? (
        <Chip tono="exito" title="Horas que aporta a la carga del mes">
          Suma {formatearHorasAprox(wo.horas_mes)} h
        </Chip>
      ) : (
        <Chip tono="neutro" title="Sin horas aprobadas: no suma a la carga">
          No suma
        </Chip>
      )}
    </span>
  )
}

/**
 * Tabla de solicitudes de soporte (WO) de una persona, dentro de la vista
 * "Por Personas", en un bloque plegable. Si la persona no tiene WOs, no se
 * muestra nada (comportamiento vigente).
 */
export function TablaWoPersona({ wos, woServidor = null }: Props) {
  if (woServidor) return <TablaWoServidor wos={woServidor} locales={wos} />
  if (wos.length === 0) return null

  return (
    <details open className="border-t bg-emerald-50/50 px-3 py-2">
      <summary className="cursor-pointer text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
        Solicitudes Soporte WO ({wos.length})
      </summary>
      <div className="mt-1">
        <TablaScroll plano>
          <table className="tabla">
            <thead>
              <tr>
                <th className="text-left">WO ID</th>
                <th className="text-left">Estado</th>
                <th className="text-left">Prioridad</th>
                <th className="text-left">F. requerida inicio</th>
                <th className="text-left">Descripción</th>
              </tr>
            </thead>
            <tbody>
              {wos.map((wo) => (
                <tr key={wo.id}>
                  <td className="font-mono font-medium">
                    <EnlaceWo woId={wo.wo_id} />
                  </td>
                  <td>{wo.status}</td>
                  <td>{wo.priority}</td>
                  <td>{wo.created_date ? wo.created_date.slice(0, 10) : '—'}</td>
                  <td className="max-w-[200px] truncate">{wo.descripcion}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TablaScroll>
      </div>
    </details>
  )
}

/** Variante con datos del servidor: horas aprobadas/estimadas/reales, fecha de fin y aporte a la carga. */
function TablaWoServidor({ wos, locales }: { wos: WoCargaEquipo[]; locales: WoPersona[] }) {
  if (wos.length === 0) return null
  const localPorId = new Map<string, WoPersona>()
  for (const local of locales) {
    localPorId.set(local.id, local)
    if (local.wo_id) localPorId.set(local.wo_id, local)
  }
  return (
    <details open className="border-t bg-emerald-50/50 px-3 py-2">
      <summary className="cursor-pointer text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
        Solicitudes Soporte WO ({wos.length})
      </summary>
      <div className="mt-1">
        <TablaScroll plano>
          <table className="tabla">
            <thead>
              <tr>
                <th className="text-left">WO ID</th>
                <th className="text-left">Estado</th>
                <th className="text-left">Prioridad</th>
                <th className="text-right">Horas aprob.</th>
                <th className="text-right">Horas est.</th>
                <th className="text-right">Horas reales</th>
                <th className="text-left">F. programada fin</th>
                <th className="text-left">Carga</th>
                <th className="text-left">Descripción</th>
              </tr>
            </thead>
            <tbody>
              {wos.map((wo) => {
                const local = localPorId.get(wo.id) ?? localPorId.get(wo.wo_id)
                return (
                  <tr key={wo.id}>
                    <td className="font-mono font-medium"><EnlaceWo woId={wo.wo_id} /></td>
                    <td>{wo.status}</td>
                    <td>{local?.priority || '—'}</td>
                    <td className="text-right tabular-nums">{formatearHorasAprox(wo.horas_aprobadas)}</td>
                    <td className="text-right tabular-nums">{formatearHorasAprox(wo.horas_estimadas)}</td>
                    <td className="text-right tabular-nums">{formatearHorasAprox(wo.horas_reales)}</td>
                    <td>{fecha(wo.fecha_programada_fin)}</td>
                    <td><ChipsWo wo={wo} /></td>
                    <td className="max-w-[200px] truncate" title={local?.descripcion}>{local?.descripcion || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TablaScroll>
      </div>
    </details>
  )
}
