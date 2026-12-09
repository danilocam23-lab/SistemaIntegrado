// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Tarjeta, TablaScroll } from '../../components/ui'
import { ESTADO_HORAS_SIGUIENTE_ANIO_EDITABLE } from '../../constantes'
import type { Requerimiento } from '../../types'

interface FilaHorasSiguienteAnio {
  clave: string
  reqId: string
  codigoReq: string
  sc: string
  squad: string
  nombreActa: string
  analista: string
  milesimas: number
  fechaComprometida: string | null
}

interface Props {
  requerimientos: Requerimiento[]
  squadPorId: Map<string, string>
  personaPorId: Map<string, string>
}

/** Horas en diezmilésimas (enteros) para sumar sin errores de coma flotante. */
function aMilesimas(valor: unknown): number {
  const n = Number(valor)
  return Number.isFinite(n) ? Math.round(n * 10000) : 0
}

const fmtHoras = (milesimas: number) =>
  (milesimas / 10000).toLocaleString('es-CO', { maximumFractionDigits: 2 })

/** Registros de horas del siguiente año de los requerimientos en estado Estimación aprobada entrega pendiente. */
export default function TablaHorasSiguienteAnio({ requerimientos, squadPorId, personaPorId }: Props) {
  const filas = useMemo<FilaHorasSiguienteAnio[]>(() => {
    const resultado: FilaHorasSiguienteAnio[] = []
    for (const req of requerimientos) {
      if (req.estado !== ESTADO_HORAS_SIGUIENTE_ANIO_EDITABLE) continue
      const squad = req.solicitud?.squad_id
        ? (squadPorId.get(String(req.solicitud.squad_id)) ?? String(req.solicitud.squad_id))
        : ''
      const analistaId = req.solicitud?.analista_requerimientos_id
      const analista = analistaId ? (personaPorId.get(String(analistaId)) ?? String(analistaId)) : '—'
      const base = {
        reqId: req.id,
        codigoReq: req.codigo_req,
        sc: req.solicitud?.codigo_sc ?? '',
        squad,
        nombreActa: req.nombre ?? '',
        analista,
      }
      for (const en of req.entregas_siguiente_anio ?? []) {
        resultado.push({
          ...base,
          clave: `${req.id}-${en.id}`,
          milesimas: aMilesimas(en.horas),
          fechaComprometida: en.fecha_entrega_comprometida ?? null,
        })
      }
      if (req.horas_siguiente_anio != null && req.horas_siguiente_anio !== '') {
        resultado.push({
          ...base,
          clave: `${req.id}-legacy`,
          milesimas: aMilesimas(req.horas_siguiente_anio),
          fechaComprometida: req.fecha_entrega_comprometida_siguiente_anio ?? null,
        })
      }
    }
    return resultado.sort((a, b) => {
      if (a.fechaComprometida !== b.fechaComprometida) {
        if (!a.fechaComprometida) return 1
        if (!b.fechaComprometida) return -1
        return a.fechaComprometida.localeCompare(b.fechaComprometida)
      }
      return a.codigoReq.localeCompare(b.codigoReq)
    })
  }, [requerimientos, squadPorId, personaPorId])

  const totalMilesimas = useMemo(() => filas.reduce((suma, f) => suma + f.milesimas, 0), [filas])

  if (filas.length === 0) return null

  return (
    <>
      <Tarjeta className="mb-4 mt-4">
        <h2 className="titulo-seccion text-sm mb-1">Horas para el siguiente año</h2>
        <p className="text-xs text-slate-500">
          Registros de horas planificadas para el siguiente año de los requerimientos en estado Estimación
          aprobada entrega pendiente.
        </p>
      </Tarjeta>

      <TablaScroll>
        <table className="tabla">
          <thead>
            <tr>
              <th>Código Req</th>
              <th>SC</th>
              <th>Squad</th>
              <th>Acta de trabajo</th>
              <th>Analista</th>
              <th className="text-right">Horas</th>
              <th className="text-center">F. Comprometida</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.clave}>
                <td>
                  <Link to={`/requerimientos/${f.reqId}`} className="enlace-accion">
                    {f.codigoReq}
                  </Link>
                </td>
                <td>{f.sc || '—'}</td>
                <td>{f.squad}</td>
                <td>{f.nombreActa}</td>
                <td>{f.analista}</td>
                <td className="text-right">{fmtHoras(f.milesimas)}</td>
                <td className="text-center">{f.fechaComprometida ? f.fechaComprometida.slice(0, 10) : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td colSpan={5}>Total ({filas.length} {filas.length === 1 ? 'registro' : 'registros'})</td>
              <td className="text-right">{fmtHoras(totalMilesimas)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </TablaScroll>
    </>
  )
}
