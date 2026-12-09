// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Aviso, Boton, Chip, Tarjeta } from '../../components/ui'
import { ETIQUETA_NIVEL, TONO_CHIP_NIVEL, formatearHorasAprox, formatearPct } from './carga'
import type { PersonaDashboard } from './calculoDesarrolladores'

const MAXIMO_FILAS = 10

function ListaPersonas({
  titulo, vacio, personas, detalle, alAbrirPersona,
}: {
  titulo: string
  vacio: string
  personas: PersonaDashboard[]
  detalle: (persona: PersonaDashboard) => string
  alAbrirPersona: (personaId: string) => void
}) {
  return (
    <Tarjeta className="min-w-0 space-y-3">
      <h3 className="titulo-seccion">{titulo} ({personas.length})</h3>
      {personas.length === 0 ? (
        <Aviso>{vacio}</Aviso>
      ) : (
        <ul className="divide-y divide-slate-100">
          {personas.slice(0, MAXIMO_FILAS).map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <Boton
                  variante="fantasma"
                  tamano="sm"
                  data-analytics-id="dashboard_desarrolladores.persona"
                  aria-label={`Abrir a ${p.nombre} en Asignaciones`}
                  onClick={() => alAbrirPersona(p.id)}
                >
                  <span className="truncate">{p.nombre}</span>
                </Boton>
                <p className="px-2 text-xs text-slate-500">{p.rol} · {p.squads.join(', ')} · {detalle(p)}</p>
              </div>
              <Chip tono={TONO_CHIP_NIVEL[p.nivel]}>
                {formatearPct(p.carga.pct_total)} % · {ETIQUETA_NIVEL[p.nivel]}
              </Chip>
            </li>
          ))}
        </ul>
      )}
      {personas.length > MAXIMO_FILAS && (
        <p className="text-xs text-slate-500">y {personas.length - MAXIMO_FILAS} más; afina los filtros para verlas.</p>
      )}
    </Tarjeta>
  )
}

export function ListasSobrecargaHolgura({
  personas, alAbrirPersona,
}: {
  personas: PersonaDashboard[]
  alAbrirPersona: (personaId: string) => void
}) {
  const sobrecarga = personas.filter((p) => p.nivel === 'sobrecarga')
  const holgura = personas
    .filter((p) => p.nivel === 'holgura')
    .sort((a, b) => a.carga.pct_total - b.carga.pct_total || a.nombre.localeCompare(b.nombre, 'es'))
  return (
    <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2">
      <ListaPersonas
        titulo="En sobrecarga"
        vacio="Nadie supera el 100 % de su capacidad con los filtros actuales."
        personas={sobrecarga}
        detalle={(p) => `${formatearHorasAprox(p.carga.horas_total - p.carga.capacidad_horas)} h sobre su capacidad`}
        alAbrirPersona={alAbrirPersona}
      />
      <ListaPersonas
        titulo="Con holgura"
        vacio="Nadie está por debajo del 70 % de su capacidad con los filtros actuales."
        personas={holgura}
        detalle={(p) => `${formatearHorasAprox(Math.max(0, p.carga.capacidad_horas - p.carga.horas_total))} h libres`}
        alAbrirPersona={alAbrirPersona}
      />
    </div>
  )
}
