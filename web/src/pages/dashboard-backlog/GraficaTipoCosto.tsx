// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Bar, BarChart, CartesianGrid, LabelList, Legend, Tooltip, XAxis, YAxis } from 'recharts'
import {
  ContenedorGrafica,
  PALETA_SERIES,
  TooltipGrafica,
  ejeCategoria,
  ejeValor,
  etiquetaBarra,
  leyenda,
  rejilla,
} from '../../components/ui/graficas'
import type { FilaTipoCosto } from './tipos'
import { fmtNumero } from './utilidades'

export default function GraficaTipoCosto({ datos }: { datos: FilaTipoCosto[] }) {
  return (
    <ContenedorGrafica
      titulo="Requerimientos por tipo de costo"
      descripcion="Cantidad de requerimientos y horas por tipo de costo (TYM / FIJO) en el periodo seleccionado; entre paréntesis, el % de requerimientos"
      alto={360}
      vacio={datos.length === 0}
    >
      <BarChart data={datos} margin={{ left: 10, right: 30, top: 50, bottom: 30 }}>
        <CartesianGrid {...rejilla()} />
        <XAxis dataKey="label" interval={0} {...ejeCategoria(11)} />
        <YAxis yAxisId="left" {...ejeValor(11)} />
        <YAxis yAxisId="right" orientation="right" {...ejeValor(11)} />
        <Tooltip content={<TooltipGrafica unidades={{ horas: 'h' }} />} />
        <Legend verticalAlign="top" height={36} {...leyenda()} />
        <Bar yAxisId="left" dataKey="reqs" name="Requerimientos" fill={PALETA_SERIES[0]} radius={[8, 8, 0, 0]} barSize={16}>
          <LabelList
            dataKey="reqs"
            formatter={(valor: unknown) => String(Number(valor ?? 0))}
            {...etiquetaBarra('top', 11)}
          />
        </Bar>
        <Bar yAxisId="right" dataKey="horas" name="Horas" fill={PALETA_SERIES[1]} radius={[8, 8, 0, 0]} barSize={16}>
          <LabelList
            dataKey="horas"
            formatter={(valor: unknown) => `${fmtNumero(Number(valor ?? 0))}h`}
            {...etiquetaBarra('top', 11)}
          />
        </Bar>
      </BarChart>
    </ContenedorGrafica>
  )
}
