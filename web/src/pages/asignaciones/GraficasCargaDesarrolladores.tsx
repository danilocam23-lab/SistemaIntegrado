// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Pie, PieChart, ReferenceLine, Tooltip, XAxis, YAxis,
} from 'recharts'
import {
  COLOR_GRAFICA, ContenedorGrafica, PALETA_SERIES, TooltipGrafica, ejeCategoria, ejeValor, etiquetaBarra,
  leyenda, rejilla,
} from '../../components/ui/graficas'
import type { NivelCarga } from './carga'
import { formatearHorasAprox, formatearPct } from './carga'
import { recortar } from './calculoDesarrolladores'
import type { GrupoCarga, PersonaDashboard, ResumenDashboard } from './calculoDesarrolladores'

const COLOR_NIVEL: Record<NivelCarga, string> = {
  sobrecarga: COLOR_GRAFICA.malo,
  alta: COLOR_GRAFICA.alerta,
  normal: COLOR_GRAFICA.ok,
  holgura: COLOR_GRAFICA.serie,
}

const COLOR_DISPONIBLE = '#cbd5e1' // slate-300: capacidad libre (neutro, no semántico)

/** Id de la fila clicada en una barra de Recharts (el dato original va en `payload`). */
function idDeBarra(dato: unknown): string | null {
  const d = dato as { id?: unknown; payload?: { id?: unknown } } | null
  const id = d?.payload?.id ?? d?.id
  return typeof id === 'string' ? id : null
}

const redondear = (n: number) => Math.round(n * 10) / 10

/* ── Carga por persona vs capacidad ───────────────────────────── */

export function GraficaCargaPersonas({
  personas, mesNombre, alAbrirPersona,
}: {
  personas: PersonaDashboard[]
  mesNombre: string
  alAbrirPersona: (personaId: string) => void
}) {
  const datos = personas.map((p) => ({
    id: p.id,
    nombre: p.nombre,
    req: redondear(p.carga.pct_req),
    sinReq: redondear(p.carga.pct_sin_req),
    wo: redondear(p.carga.pct_wo),
    total: redondear(p.carga.pct_total),
  }))
  const nombres = new Map(datos.map((d) => [d.id, d.nombre]))
  const maximo = Math.max(110, ...datos.map((d) => d.total + 5))
  const abrir = (dato: unknown) => {
    const id = idDeBarra(dato)
    if (id) alAbrirPersona(id)
  }
  return (
    <ContenedorGrafica
      titulo="Carga por persona vs capacidad"
      descripcion={`${mesNombre} · % de la capacidad del mes. Referencias en 70 %, 90 % y 100 %. Clic en una barra abre Asignaciones.`}
      alto={Math.max(240, datos.length * 30 + 50)}
      altoMaximo={560}
      vacio={datos.length === 0}
    >
      <BarChart data={datos} layout="vertical" margin={{ top: 8, right: 24, bottom: 8, left: 0 }}>
        <CartesianGrid {...rejilla('vertical')} />
        <XAxis type="number" domain={[0, maximo]} {...ejeValor()} tickFormatter={(v: number) => `${v}%`} />
        <YAxis
          type="category" dataKey="id" width={132} interval={0} {...ejeCategoria()}
          tickFormatter={(v: string) => recortar(nombres.get(v) ?? '')}
        />
        <Tooltip
          content={<TooltipGrafica sufijo=" %" />}
          labelFormatter={(valor) => nombres.get(String(valor)) ?? 'Persona no disponible'}
        />
        <Legend {...leyenda()} />
        <ReferenceLine x={70} stroke={COLOR_GRAFICA.eje} strokeDasharray="4 4" />
        <ReferenceLine x={90} stroke={COLOR_GRAFICA.alerta} strokeDasharray="4 4" />
        <ReferenceLine x={100} stroke={COLOR_GRAFICA.malo} strokeDasharray="4 4" />
        <Bar dataKey="req" name="Requerimientos" stackId="carga" fill={PALETA_SERIES[0]} cursor="pointer" onClick={abrir} isAnimationActive={false} />
        <Bar dataKey="sinReq" name="Sin requerimiento" stackId="carga" fill={PALETA_SERIES[1]} cursor="pointer" onClick={abrir} isAnimationActive={false} />
        <Bar dataKey="wo" name="WO soporte" stackId="carga" fill={PALETA_SERIES[2]} radius={[0, 6, 6, 0]} cursor="pointer" onClick={abrir} isAnimationActive={false} />
      </BarChart>
    </ContenedorGrafica>
  )
}

/* ── Dona de distribución de horas ────────────────────────────── */

export function GraficaDistribucionHoras({ resumen, mesNombre }: { resumen: ResumenDashboard; mesNombre: string }) {
  const datos = [
    { nombre: 'Requerimientos', horas: redondear(resumen.horasReq), color: PALETA_SERIES[0] as string },
    { nombre: 'Sin requerimiento', horas: redondear(resumen.horasSinReq), color: PALETA_SERIES[1] as string },
    { nombre: 'WO soporte', horas: redondear(resumen.horasWo), color: PALETA_SERIES[2] as string },
    { nombre: 'Capacidad libre', horas: redondear(resumen.horasDisponibles), color: COLOR_DISPONIBLE },
  ].filter((d) => d.horas > 0)
  const resumenTexto = datos.map((d) => `${d.nombre} ${formatearHorasAprox(d.horas)} h`).join(' · ')
  return (
    <ContenedorGrafica
      titulo="Distribución de horas"
      descripcion={`${mesNombre} · ${resumenTexto || 'sin horas'}`}
      alto={260}
      vacio={datos.length === 0}
    >
      <PieChart>
        <Pie data={datos} dataKey="horas" nameKey="nombre" innerRadius={55} outerRadius={90} paddingAngle={2} isAnimationActive={false}>
          {datos.map((d) => <Cell key={d.nombre} fill={d.color} />)}
        </Pie>
        <Tooltip content={<TooltipGrafica sufijo=" h" />} />
        <Legend {...leyenda()} />
      </PieChart>
    </ContenedorGrafica>
  )
}

/* ── Carga promedio por squad / rol ───────────────────────────── */

export function GraficaCargaPorGrupo({
  titulo, grupos, nota,
}: {
  titulo: string
  grupos: GrupoCarga[]
  nota?: string
}) {
  const datos = grupos.map((g) => ({ ...g, promedio: redondear(g.promedio) }))
  const maximo = Math.max(110, ...datos.map((d) => d.promedio + 10))
  return (
    <ContenedorGrafica
      titulo={titulo}
      descripcion={nota ?? 'Promedio de % de carga de las personas del grupo'}
      alto={Math.max(180, datos.length * 38 + 40)}
      altoMaximo={420}
      vacio={datos.length === 0}
    >
      <BarChart data={datos} layout="vertical" margin={{ top: 8, right: 40, bottom: 8, left: 0 }}>
        <CartesianGrid {...rejilla('vertical')} />
        <XAxis type="number" domain={[0, maximo]} {...ejeValor()} tickFormatter={(v: number) => `${v}%`} />
        <YAxis
          type="category" dataKey="nombre" width={110} interval={0} {...ejeCategoria()}
          tickFormatter={(v: string) => recortar(v, 16)}
        />
        <Tooltip
          content={<TooltipGrafica sufijo=" %" />}
          labelFormatter={(valor) => {
            const g = datos.find((d) => d.nombre === String(valor))
            return g ? `${g.nombre} · ${g.personas} persona${g.personas === 1 ? '' : 's'}` : String(valor)
          }}
        />
        <ReferenceLine x={100} stroke={COLOR_GRAFICA.malo} strokeDasharray="4 4" />
        <Bar dataKey="promedio" name="Carga promedio" radius={[0, 6, 6, 0]} barSize={20} isAnimationActive={false}>
          {datos.map((d) => <Cell key={d.nombre} fill={COLOR_NIVEL[d.nivel]} />)}
          <LabelList dataKey="promedio" {...etiquetaBarra('right', 11)} formatter={(v: unknown) => `${formatearPct(Number(v))}%`} />
        </Bar>
      </BarChart>
    </ContenedorGrafica>
  )
}
