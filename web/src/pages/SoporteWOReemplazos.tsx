// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useMemo, useState } from 'react'
import { useLista } from '../api/hooks'
import { Aviso, BarraFiltros, Boton, Campo, Chip, EncabezadoPagina, Icono, TablaScroll } from '../components/ui'
import { useAplicacion } from '../context/AplicacionContext'
import { useAuth } from '../context/AuthContext'
import AgregarWOReemplazoModal from './soporte-wo-reemplazos/AgregarWOReemplazoModal'
import EditarWOReemplazoModal from './soporte-wo-reemplazos/EditarWOReemplazoModal'
import EliminarWOReemplazoModal from './soporte-wo-reemplazos/EliminarWOReemplazoModal'
import { fechaDMA, formatearHoras } from './soporte-wo-reemplazos/tipos'
import type { WOReemplazo } from './soporte-wo-reemplazos/tipos'

export default function SoporteWOReemplazos() {
  const { tienePermiso } = useAuth()
  const { modoConsolidado } = useAplicacion()
  const { datos, cargando, error, recargar } = useLista<WOReemplazo>('/soporte/wo-reemplazos')
  const [filtro, setFiltro] = useState('')
  const [agregando, setAgregando] = useState(false)
  const [editando, setEditando] = useState<WOReemplazo | null>(null)
  const [eliminando, setEliminando] = useState<WOReemplazo | null>(null)

  const puedeEditar = tienePermiso('soporte.wo_reemplazos.editar') && !modoConsolidado

  const filtrados = useMemo(() => {
    const q = filtro.trim().toLowerCase()
    if (!q) return datos
    return datos.filter(
      (d) => d.work_order_id.toLowerCase().includes(q) || (d.observacion ?? '').toLowerCase().includes(q),
    )
  }, [datos, filtro])

  const totalHoras = useMemo(
    () => filtrados.reduce((suma, d) => suma + (Number(d.horas_aprobadas) || 0), 0),
    [filtrados],
  )

  return (
    <div>
      <EncabezadoPagina
        icono={<Icono nombre="alerta" />}
        titulo="WO Reemplazo o inconsistencias"
        acciones={
          puedeEditar && (
            <Boton variante="primario" onClick={() => setAgregando(true)}>
              Agregar
            </Boton>
          )
        }
      />

      {modoConsolidado && (
        <Aviso tono="info">En modo consolidado solo se puede consultar. Elige un squad para agregar o editar.</Aviso>
      )}
      {error && <Aviso tono="error">{error}</Aviso>}

      <BarraFiltros>
        <Campo
          etiqueta="Buscar"
          placeholder="WO u observación"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        />
        <Chip tono="marca">{filtrados.length} WO</Chip>
        <Chip tono="neutro">{formatearHoras(totalHoras)} h aprobadas</Chip>
      </BarraFiltros>

      {cargando ? (
        <p className="p-4 text-sm text-slate-500">Cargando…</p>
      ) : (
        <TablaScroll>
          <table className="tabla min-w-max">
            <thead className="sticky top-0 z-10">
              <tr>
                <th>WO</th>
                <th>Horas aprobadas</th>
                <th>Fecha End Assignment Task 30</th>
                <th>Observación</th>
                <th>Registrado</th>
                {puedeEditar && <th>Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {filtrados.length === 0 ? (
                <tr>
                  <td colSpan={puedeEditar ? 6 : 5} className="text-center text-slate-500">
                    {datos.length === 0 ? 'Aún no hay WO registradas' : 'Ninguna WO coincide con el filtro'}
                  </td>
                </tr>
              ) : (
                filtrados.map((fila) => (
                  <tr key={fila.id}>
                    <td className="font-medium">{fila.work_order_id}</td>
                    <td className="text-right">{formatearHoras(fila.horas_aprobadas)}</td>
                    <td>{fechaDMA(fila.end_assignment_task_30)}</td>
                    <td className="max-w-md whitespace-pre-wrap">{fila.observacion ?? ''}</td>
                    <td>{fechaDMA(fila.creado_en)}</td>
                    {puedeEditar && (
                      <td>
                        <div className="flex gap-2">
                          <Boton variante="secundario" tamano="sm" onClick={() => setEditando(fila)}>
                            Editar
                          </Boton>
                          <Boton variante="peligro-suave" tamano="sm" onClick={() => setEliminando(fila)}>
                            Eliminar
                          </Boton>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TablaScroll>
      )}

      <AgregarWOReemplazoModal abierto={agregando} onCerrar={() => setAgregando(false)} onGuardado={recargar} />
      <EditarWOReemplazoModal item={editando} onCerrar={() => setEditando(null)} onGuardado={recargar} />
      <EliminarWOReemplazoModal item={eliminando} onCerrar={() => setEliminando(null)} onEliminado={recargar} />
    </div>
  )
}
