// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Tooltip, XAxis, YAxis } from 'recharts'
import { Aviso, Chip, Tarjeta } from '../../components/ui'
import {
  COLOR_GRAFICA, ContenedorGrafica, PALETA_SERIES, TooltipGrafica, ejeCategoria, ejeValor, etiquetaBarra,
  leyenda, rejilla,
} from '../../components/ui/graficas'
import { recortar } from './calculoDesarrolladores'
import type { RequerimientoConPersonas, ResumenAzure } from './calculoDesarrolladores'

const redondear = (n: number) => Math.round(n * 10) / 10

/* ── Horas Azure por requerimiento ────────────────────────────── */

export function GraficaHorasAzure({
  azure, cargando, error, mesNombre,
}: {
  azure: ResumenAzure
  cargando: boolean
  error: string
  mesNombre: string
}) {
  const datos = azure.conFeature.map((r) => ({
    id: r.id,
    etiqueta: r.etiqueta,
    nombre: r.nombre,
    estimadas: redondear(r.estimadas),
    trabajadas: redondear(r.trabajadas),
    restantes: redondear(r.restantes),
  }))
  const porId = new Map(datos.map((d) => [d.id, d]))
  if (cargando) {
    return <div role="status"><Aviso>Cargando horas de Azure DevOps…</Aviso></div>
  }
  if (error) {
    return <div role="alert"><Aviso tono="error">{error}. Usa «Actualizar» para reintentar.</Aviso></div>
  }
  return (
    <ContenedorGrafica
      titulo="Horas Azure por requerimiento"
      descripcion={`Requerimientos con asignación vigente en ${mesNombre} · estimadas, trabajadas y restantes de la Feature vinculada`}
      alto={Math.max(240, datos.length * 66 + 50)}
      altoMaximo={560}
      vacio={datos.length === 0}
    >
      <BarChart data={datos} layout="vertical" margin={{ top: 8, right: 24, bottom: 8, left: 0 }}>
        <CartesianGrid {...rejilla('vertical')} />
        <XAxis type="number" {...ejeValor()} tickFormatter={(v: number) => `${v} h`} />
        <YAxis
          type="category" dataKey="id" width={112} interval={0} {...ejeCategoria()}
          tickFormatter={(v: string) => recortar(porId.get(v)?.etiqueta ?? '', 16)}
        />
        <Tooltip
          content={<TooltipGrafica sufijo=" h" />}
          labelFormatter={(valor) => {
            const d = porId.get(String(valor))
            return d ? `${d.etiqueta}${d.nombre ? ` · ${d.nombre}` : ''}` : 'Requerimiento no disponible'
          }}
        />
        <Legend {...leyenda()} />
        <Bar dataKey="estimadas" name="Estimadas" fill={PALETA_SERIES[1]} radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false} />
        <Bar dataKey="trabajadas" name="Trabajadas" fill={PALETA_SERIES[0]} radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false} />
        <Bar dataKey="restantes" name="Restantes" fill={PALETA_SERIES[2]} radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false} />
      </BarChart>
    </ContenedorGrafica>
  )
}

/* ── Ranking de requerimientos con más personas ───────────────── */

export function GraficaRankingRequerimientos({
  requerimientos, mesNombre,
}: {
  requerimientos: RequerimientoConPersonas[]
  mesNombre: string
}) {
  const datos = requerimientos.slice(0, 10).map((r) => ({
    id: r.id, etiqueta: r.etiqueta, nombre: r.nombre, personas: r.personas,
  }))
  const porId = new Map(datos.map((d) => [d.id, d]))
  return (
    <ContenedorGrafica
      titulo="Requerimientos con más personas"
      descripcion={`${mesNombre} · top ${datos.length} de ${requerimientos.length} requerimientos con asignación vigente`}
      alto={Math.max(180, datos.length * 34 + 40)}
      vacio={datos.length === 0}
    >
      <BarChart data={datos} layout="vertical" margin={{ top: 8, right: 36, bottom: 8, left: 0 }}>
        <CartesianGrid {...rejilla('vertical')} />
        <XAxis type="number" domain={[0, 'auto']} {...ejeValor()} />
        <YAxis
          type="category" dataKey="id" width={112} interval={0} {...ejeCategoria()}
          tickFormatter={(v: string) => recortar(porId.get(v)?.etiqueta ?? '', 16)}
        />
        <Tooltip
          content={<TooltipGrafica sufijo=" personas" />}
          labelFormatter={(valor) => {
            const d = porId.get(String(valor))
            return d ? `${d.etiqueta}${d.nombre ? ` · ${d.nombre}` : ''}` : 'Requerimiento no disponible'
          }}
        />
        <Bar dataKey="personas" name="Personas" fill={COLOR_GRAFICA.serie} radius={[0, 6, 6, 0]} barSize={20} isAnimationActive={false}>
          <LabelList dataKey="personas" {...etiquetaBarra('right', 11)} />
        </Bar>
      </BarChart>
    </ContenedorGrafica>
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
            Feature vinculada; no aparecen en la gráfica de horas.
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
