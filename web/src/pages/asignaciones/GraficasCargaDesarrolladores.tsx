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
import type { GrupoCarga, ResumenDashboard } from './calculoDesarrolladores'

const COLOR_NIVEL: Record<NivelCarga, string> = {
  sobrecarga: COLOR_GRAFICA.malo,
  alta: COLOR_GRAFICA.alerta,
  normal: COLOR_GRAFICA.ok,
  holgura: COLOR_GRAFICA.serie,
}

const COLOR_DISPONIBLE = '#cbd5e1' // slate-300: capacidad libre (neutro, no semántico)

const redondear = (n: number) => Math.round(n * 10) / 10

/* ── Dona de distribución de horas ────────────────────────────── */

export function GraficaDistribucionHoras({ resumen, mesNombre }: { resumen: ResumenDashboard; mesNombre: string }) {
  const datos = [
    { nombre: 'Requerimientos (Azure)', horas: redondear(resumen.horasAzure), color: PALETA_SERIES[0] as string },
    { nombre: 'Sin requerimiento', horas: redondear(resumen.horasSinReq), color: PALETA_SERIES[1] as string },
    { nombre: 'WO soporte', horas: redondear(resumen.horasWo), color: PALETA_SERIES[2] as string },
    { nombre: 'Capacidad libre', horas: redondear(resumen.horasDisponibles), color: COLOR_DISPONIBLE },
  ].filter((d) => d.horas > 0)
  const resumenTexto = datos.map((d) => `${d.nombre} ${formatearHorasAprox(d.horas)} h`).join(' · ')
  return (
    <div className="min-w-0 space-y-2">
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
      <p className="text-xs text-slate-500">
        Nota: «Requerimientos (Azure)» son horas reales trabajadas en Azure DevOps; las demás son horas de la carga
        (sin requerimiento, WO de soporte y capacidad libre).
      </p>
    </div>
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
