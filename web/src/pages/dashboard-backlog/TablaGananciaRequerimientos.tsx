// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Aviso, Chip, TablaScroll } from '../../components/ui'
import { formatearHorasAprox as formatearHoras } from '../asignaciones/carga'
import type { CifrasGanancia, FilaGananciaRequerimiento } from '../asignaciones/calculoDesarrolladores'

function ChipGanancia({ fila }: { fila: CifrasGanancia }) {
  if (fila.diferencia > 0) return <Chip tono="exito">Con ganancia</Chip>
  return <Chip tono={fila.diferencia < 0 ? 'error' : 'alerta'}>Sin ganancia</Chip>
}

interface Props {
  filas: FilaGananciaRequerimiento[]
  total: CifrasGanancia
  /** Texto de vigencia (mes único o varios meses) que encabeza la descripción. */
  vigencia: string
  cargando: boolean
  error: string
}

/** Tabla «Ganancia por requerimiento»; carga y error se muestran dentro de la tarjeta, sin cifras parciales. */
export default function TablaGananciaRequerimientos({ filas, total, vigencia, cargando, error }: Props) {
  return (
    <div className="tarjeta min-w-0">
      <div className="tarjeta-encabezado">
        <div className="min-w-0">
          <h3 className="titulo-seccion">Ganancia por requerimiento</h3>
          <p className="subtitulo-pagina">
            {`${vigencia}. Metodología = estimadas × 90 %; Azure = completed_work acumulado de la Feature; diferencia = metodología − Azure`}
          </p>
        </div>
      </div>
      <div className="tarjeta-pad">
        {error ? (
          <div role="alert">
            <Aviso tono="error">{error}. No se muestran cifras parciales; recarga la página para reintentar.</Aviso>
          </div>
        ) : cargando ? (
          <div role="status"><Aviso>Cargando la ganancia por requerimiento (asignaciones y horas de Azure DevOps)…</Aviso></div>
        ) : filas.length === 0 ? (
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
      </div>
    </div>
  )
}
