// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { CONSOLIDADO } from '../../api/client'
import { Aviso, Chip, Selector, TablaScroll } from '../../components/ui'
import { useAplicacion } from '../../context/AplicacionContext'
import type { useHomologacionAplicaciones } from './useHomologacionAplicaciones'

type Homologacion = ReturnType<typeof useHomologacionAplicaciones>

const ESTADOS = {
  guardada: { texto: 'Guardada', tono: 'exito' },
  nombre: { texto: 'Por nombre', tono: 'marca' },
  nuevo: { texto: 'Nuevo', tono: 'alerta' },
} as const

export default function HomologacionAplicaciones({
  homologacion,
  deshabilitado,
}: {
  homologacion: Homologacion
  deshabilitado: boolean
}) {
  const { aplicaciones } = useAplicacion()
  if (!homologacion.visible) return null
  const squads = aplicaciones.filter((a) => a.activa && a.codigo !== CONSOLIDADO)
  const { nuevos } = homologacion

  return (
    <section className="space-y-2" aria-label="Homologación de aplicaciones">
      <h3 className="text-sm font-medium text-slate-700">Homologación de aplicaciones</h3>
      {homologacion.cargando && <Aviso tono="info">Resolviendo homologaciones…</Aviso>}
      {homologacion.error && <Aviso tono="error">{homologacion.error}</Aviso>}
      {nuevos > 0 && (
        <Aviso tono="alerta">
          Se encontraron {nuevos} {nuevos === 1 ? 'aplicación' : 'aplicaciones'} sin homologar. Se
          cargarán con el mismo valor del Excel; puedes asignarles un squad si quieres.
        </Aviso>
      )}
      {homologacion.filas.length > 0 && (
        <TablaScroll>
          <table className="tabla">
            <thead>
              <tr>
                <th>Valor en el Excel</th>
                <th>Squad</th>
                <th>Estado</th>
                <th>Filas</th>
              </tr>
            </thead>
            <tbody>
              {homologacion.filas.map((f) => {
                const estado = ESTADOS[f.origen ?? 'nuevo']
                return (
                  <tr key={f.valor}>
                    <td>{f.valor}</td>
                    <td>
                      <Selector
                        compacto
                        aria-label={`Squad para ${f.valor}`}
                        value={f.codigo}
                        disabled={deshabilitado}
                        onChange={(e) => homologacion.elegir(f.valor, e.target.value)}
                      >
                        {f.origen !== 'guardada' && <option value="">Mantener «{f.valor}»</option>}
                        {squads.map((a) => (
                          <option key={a.codigo} value={a.codigo}>
                            {a.nombre}
                          </option>
                        ))}
                      </Selector>
                    </td>
                    <td>
                      <Chip tono={estado.tono}>{estado.texto}</Chip>
                    </td>
                    <td>{f.filas}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TablaScroll>
      )}
    </section>
  )
}
