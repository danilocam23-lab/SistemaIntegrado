// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useMemo, useRef, useState } from 'react'
import client from '../api/client'
import { mensajeError } from '../api/hooks'
import { useAuth } from '../context/AuthContext'
import { AreaTexto, Aviso, Boton, Campo, Chip, EncabezadoPagina, FiltroDesplegable, Icono, Kpi, Selector, Tarjeta, TablaScroll } from '../components/ui'
import { COLOR_GRAFICA } from '../components/ui/graficas'

interface RegistroSoporte {
  id: string
  lider: string
  squad: string
  datos: Record<string, string>
}

interface ListadoResponse {
  registros: RegistroSoporte[]
}

type EstadoResumen = {
  total: number
  cumple: number
  noCumple: number
}

type AnsTipo = 'oportunidad' | 'cumplimiento' | 'inicio'

const ANS_DETALLE_CAMPOS: Record<AnsTipo, { levantado: string; observaciones: string }> = {
  oportunidad: {
    levantado: 'Se_levanto_ANS_Oportunidad',
    observaciones: 'Observaciones_ANS_Oportunidad',
  },
  cumplimiento: {
    levantado: 'Se_levanto_ANS_Cumplimiento',
    observaciones: 'Observaciones_ANS_Cumplimiento',
  },
  inicio: {
    levantado: 'Se_levanto_ANS_inicio_trabajo',
    observaciones: 'Observaciones_ANS_inicio_trabajo',
  },
}

function estadoANS(valor: string | undefined): 'CUMPLE' | 'NO_CUMPLE' | 'OTRO' {
  const v = (valor ?? '').trim().toUpperCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
  if (v === 'CUMPLE') return 'CUMPLE'
  if (v === 'NO CUMPLE' || (v.startsWith('NO ') && v.includes('CUMPLE'))) return 'NO_CUMPLE'
  return 'OTRO'
}

function crearResumen() {
  return { total: 0, cumple: 0, noCumple: 0 }
}

function ordenarPorWorkOrderID(a: RegistroSoporte, b: RegistroSoporte): number {
  const woA = (a.datos?.['Work Order ID'] ?? '').trim()
  const woB = (b.datos?.['Work Order ID'] ?? '').trim()
  return woA.localeCompare(woB, 'es', { numeric: true, sensitivity: 'base' })
}

function seLevantoAns(registro: RegistroSoporte, tipo: AnsTipo): boolean {
  const valor = (registro.datos?.[ANS_DETALLE_CAMPOS[tipo].levantado] ?? '').trim().toUpperCase()
  return valor === 'SI' || valor === 'TRUE' || valor === '1'
}

function observacionesAns(registro: RegistroSoporte, tipo: AnsTipo): string {
  return registro.datos?.[ANS_DETALLE_CAMPOS[tipo].observaciones] ?? ''
}

const MESES_LABELS = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']

export default function SoporteDetalleANS() {
  const { tienePermiso } = useAuth()
  const puedeActualizar = tienePermiso('soporte.detalle_ans.editar')
  const [cargando, setCargando] = useState(true)
  const [aviso, setAviso] = useState('')
  const [registros, setRegistros] = useState<RegistroSoporte[]>([])
  const [filtroWo, setFiltroWo] = useState('')
  const [filtroAssignedTo, setFiltroAssignedTo] = useState('')
  const [anosActivos, setAnosActivos] = useState<Set<string>>(new Set())
  const [mesesActivos, setMesesActivos] = useState<Set<string>>(new Set())
  const [abiertas, setAbiertas] = useState({
    oportunidad: false,
    cumplimiento: false,
    inicio: false,
  })
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  async function cargarANS(wo?: string, assigned?: string, anos?: Set<string>, meses?: Set<string>): Promise<void> {
    setCargando(true)
    setAviso('')
    try {
      const params = new URLSearchParams()
      const _wo = wo ?? filtroWo
      const _assigned = assigned ?? filtroAssignedTo
      const _anos = anos ?? anosActivos
      const _meses = meses ?? mesesActivos
      if (_wo) params.set('filtro_wo', _wo)
      if (_assigned) params.set('filtro_assigned', _assigned)
      if (_anos.size === 1) params.set('filtro_ano', [..._anos][0])
      if (_meses.size === 1) params.set('filtro_mes', [..._meses][0])
      const { data } = await client.get<ListadoResponse>(`/soporte/solicitudes-fabrica/ans-datos?${params}`)
      setRegistros(data.registros ?? [])
    } catch (err) {
      setAviso(mensajeError(err))
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    void cargarANS()
  }, [])

  // ─── Años disponibles desde End Assignment Task 30 ─────────────
  const anosDisponibles = useMemo(() => {
    const s = new Set<string>()
    registros.forEach((r) => {
      const fecha = r.datos?.['End Assignment Task 30']
      if (fecha && fecha.length >= 4) s.add(fecha.substring(0, 4))
    })
    return Array.from(s).sort()
  }, [registros])

  const assignedToOpciones = useMemo(() => {
    const unicos = new Set<string>()
    registros.forEach((r) => {
      const valor = (r.datos?.['Assigned To'] ?? '').trim()
      if (valor) unicos.add(valor)
    })
    return Array.from(unicos).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
  }, [registros])

  // Filtrado local solo para año/mes multi-select (servidor ya filtró WO y Assigned)
  const registrosFiltrados = useMemo(() => {
    if (anosActivos.size === 0 && mesesActivos.size === 0) return registros
    return registros.filter((r) => {
      const fecha = r.datos?.['End Assignment Task 30'] ?? ''
      const ano = fecha.substring(0, 4)
      const mm = String(Number(fecha.substring(5, 7)))
      if (anosActivos.size > 0 && !anosActivos.has(ano)) return false
      if (mesesActivos.size > 0 && !mesesActivos.has(mm)) return false
      return true
    })
  }, [registros, anosActivos, mesesActivos])

  const resumen = useMemo(() => {
    const oportunidad: EstadoResumen = crearResumen()
    const cumplimiento: EstadoResumen = crearResumen()
    const inicio: EstadoResumen = crearResumen()

    // Cada registro cuenta siempre hacia el total (denominador real). Solo se marca
    // como "cumple" si el estado es explícitamente CUMPLE; cualquier otro valor
    // (NO CUMPLE, "Sin información", vacío, etc.) se contabiliza como no-cumple,
    // para que el % de la card refleje el cumplimiento real y no solo el de los
    // registros con estado explícito.
    registrosFiltrados.forEach((r) => {
      const estadoOportunidad = estadoANS(r.datos?.['Estado_ANS_Oportunidad'])
      oportunidad.total++
      if (estadoOportunidad === 'CUMPLE') oportunidad.cumple++
      else oportunidad.noCumple++

      const estadoCumplimiento = estadoANS(r.datos?.['Estado_ANS_Cumplimiento'])
      cumplimiento.total++
      if (estadoCumplimiento === 'CUMPLE') cumplimiento.cumple++
      else cumplimiento.noCumple++

      const estadoInicio = estadoANS(r.datos?.['Estado_ANS_inicio_trabajo'])
      inicio.total++
      if (estadoInicio === 'CUMPLE') inicio.cumple++
      else inicio.noCumple++
    })

    return { oportunidad, cumplimiento, inicio }
  }, [registrosFiltrados])

  const registrosOportunidad = useMemo(
    () => registrosFiltrados
      .filter((r) => estadoANS(r.datos?.['Estado_ANS_Oportunidad']) !== 'CUMPLE')
      .sort(ordenarPorWorkOrderID),
    [registrosFiltrados],
  )
  const registrosCumplimiento = useMemo(
    () => registrosFiltrados
      .filter((r) => estadoANS(r.datos?.['Estado_ANS_Cumplimiento']) !== 'CUMPLE')
      .sort(ordenarPorWorkOrderID),
    [registrosFiltrados],
  )
  const registrosInicio = useMemo(
    () => registrosFiltrados
      .filter((r) => estadoANS(r.datos?.['Estado_ANS_inicio_trabajo']) !== 'CUMPLE')
      .sort(ordenarPorWorkOrderID),
    [registrosFiltrados],
  )

  const hayFiltroFecha = anosActivos.size > 0 || mesesActivos.size > 0

  function actualizarRegistroLocal(actualizado: RegistroSoporte) {
    setRegistros((actuales) => actuales.map((r) => (r.id === actualizado.id ? actualizado : r)))
  }

  if (cargando) {
    return (
      <div className="space-y-4">
        <EncabezadoPagina
          icono={<Icono nombre="soporte" />}
          titulo="Detalle ANS"
          descripcion="Vista de seguimiento ANS para solicitudes de soporte."
        />
        <Tarjeta>
          <p role="status" className="py-8 text-center text-sm text-slate-500">Cargando detalle ANS…</p>
        </Tarjeta>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <EncabezadoPagina
        icono={<Icono nombre="soporte" />}
        titulo="Detalle ANS"
        descripcion="Vista de seguimiento ANS para solicitudes de soporte."
      />

      {aviso && <Aviso tono="error">{aviso}</Aviso>}

      {/* ─── Filtros ─── */}
      <Tarjeta className="space-y-3">
        {/* Work Order ID + Assigned To */}
        <div className="grid gap-4 md:grid-cols-2">
          <Campo
            etiqueta="Filtrar por Work Order ID"
            className="w-full"
            placeholder="Buscar Work Order ID…"
            value={filtroWo}
            onChange={(e) => {
              const v = e.target.value
              setFiltroWo(v)
              if (debounceRef.current) clearTimeout(debounceRef.current)
              debounceRef.current = setTimeout(() => void cargarANS(v), 500)
            }}
          />
          <Selector
            etiqueta="Filtrar por Assigned To"
            className="w-full"
            value={filtroAssignedTo}
            onChange={(e) => {
              const v = e.target.value
              setFiltroAssignedTo(v)
              void cargarANS(undefined, v)
            }}
          >
            <option value="">Todos</option>
            {assignedToOpciones.map((persona) => (
              <option key={persona} value={persona}>{persona}</option>
            ))}
          </Selector>
        </div>

        {/* Filtros Año / Mes por End Assignment Task 30 */}
        <div className="border-t border-slate-100 pt-3">
          <p className="etiqueta-sup">
            <Icono nombre="calendario" className="mr-1 inline-block h-3.5 w-3.5 align-text-bottom" />
            Filtrar por End Assignment Task 30
          </p>
          <div className="flex flex-wrap items-start gap-3">
            <FiltroDesplegable
              label="Año"
              icono={<Icono nombre="calendario" />}
              opciones={anosDisponibles}
              activos={anosActivos}
              setActivos={setAnosActivos}
              anchoPanel="170px"
            />
            <FiltroDesplegable
              label="Mes"
              icono={<Icono nombre="calendario" />}
              opciones={MESES_LABELS}
              activos={mesesActivos}
              setActivos={setMesesActivos}
              esMes
              anchoPanel="240px"
            />

            {hayFiltroFecha && (
              <Boton
                variante="secundario"
                tamano="sm"
                icono={<Icono nombre="x" />}
                onClick={() => { setAnosActivos(new Set()); setMesesActivos(new Set()) }}
              >
                Limpiar fechas
              </Boton>
            )}
          </div>
        </div>
      </Tarjeta>

      <div className="grid gap-4 md:grid-cols-3">
        <Kpi
          rotulo="ANS Oportunidad"
          valor={`${(resumen.oportunidad.total > 0 ? (resumen.oportunidad.cumple / resumen.oportunidad.total) * 100 : 0).toFixed(2)}%`}
          nota={
            <>
              Cumple: {resumen.oportunidad.cumple} / {resumen.oportunidad.total}
              <br />
              No cumple: {resumen.oportunidad.noCumple}
            </>
          }
          acento={COLOR_GRAFICA.ok}
        />
        <Kpi
          rotulo="ANS Cumplimiento"
          valor={`${(resumen.cumplimiento.total > 0 ? (resumen.cumplimiento.cumple / resumen.cumplimiento.total) * 100 : 0).toFixed(2)}%`}
          nota={
            <>
              Cumple: {resumen.cumplimiento.cumple} / {resumen.cumplimiento.total}
              <br />
              No cumple: {resumen.cumplimiento.noCumple}
            </>
          }
          acento={COLOR_GRAFICA.alerta}
        />
        <Kpi
          rotulo="ANS Inicio Trabajo"
          valor={`${(resumen.inicio.total > 0 ? (resumen.inicio.cumple / resumen.inicio.total) * 100 : 0).toFixed(2)}%`}
          nota={
            <>
              Cumple: {resumen.inicio.cumple} / {resumen.inicio.total}
              <br />
              No cumple: {resumen.inicio.noCumple}
            </>
          }
          acento={COLOR_GRAFICA.serie}
        />
      </div>

      <DetalleTablaANS
        titulo="Detalle ANS Oportunidad"
        registros={registrosOportunidad}
        tipo="oportunidad"
        estadoKey="Estado_ANS_Oportunidad"
        estadoLabel="Estado ANS Oportunidad"
        abierta={abiertas.oportunidad}
        onToggle={() => setAbiertas((v) => ({ ...v, oportunidad: !v.oportunidad }))}
        onActualizado={actualizarRegistroLocal}
        onAviso={setAviso}
        puedeActualizar={puedeActualizar}
      />
      <DetalleTablaANS
        titulo="Detalle ANS Cumplimiento"
        registros={registrosCumplimiento}
        tipo="cumplimiento"
        estadoKey="Estado_ANS_Cumplimiento"
        estadoLabel="Estado ANS Cumplimiento"
        abierta={abiertas.cumplimiento}
        onToggle={() => setAbiertas((v) => ({ ...v, cumplimiento: !v.cumplimiento }))}
        onActualizado={actualizarRegistroLocal}
        onAviso={setAviso}
        puedeActualizar={puedeActualizar}
      />
      <DetalleTablaANS
        titulo="Detalle ANS Inicio Trabajo"
        registros={registrosInicio}
        tipo="inicio"
        estadoKey="Estado_ANS_inicio_trabajo"
        estadoLabel="Estado ANS Inicio Trabajo"
        abierta={abiertas.inicio}
        onToggle={() => setAbiertas((v) => ({ ...v, inicio: !v.inicio }))}
        onActualizado={actualizarRegistroLocal}
        onAviso={setAviso}
        puedeActualizar={puedeActualizar}
      />
    </div>
  )
}

function DetalleTablaANS({
  titulo,
  registros,
  tipo,
  estadoKey,
  estadoLabel,
  abierta,
  onToggle,
  onActualizado,
  onAviso,
  puedeActualizar,
}: {
  titulo: string
  registros: RegistroSoporte[]
  tipo: AnsTipo
  estadoKey: 'Estado_ANS_Oportunidad' | 'Estado_ANS_Cumplimiento' | 'Estado_ANS_inicio_trabajo'
  estadoLabel: string
  abierta: boolean
  onToggle: () => void
  onActualizado: (registro: RegistroSoporte) => void
  onAviso: (mensaje: string) => void
  puedeActualizar: boolean
}) {
  const [observaciones, setObservaciones] = useState<Record<string, string>>({})
  const [guardandoCheck, setGuardandoCheck] = useState<Set<string>>(new Set())
  const [guardandoObservacion, setGuardandoObservacion] = useState<Set<string>>(new Set())
  const [visibles, setVisibles] = useState(50)

  useEffect(() => {
    setObservaciones((actuales) => {
      const siguiente = { ...actuales }
      registros.forEach((registro) => {
        if (siguiente[registro.id] === undefined) {
          siguiente[registro.id] = observacionesAns(registro, tipo)
        }
      })
      return siguiente
    })
  }, [registros, tipo])

  async function guardarCheck(registro: RegistroSoporte, checked: boolean) {
    if (!puedeActualizar) {
      onAviso('No tienes permiso para actualizar el detalle ANS.')
      return
    }
    const datosOptimistas = {
      ...registro.datos,
      [ANS_DETALLE_CAMPOS[tipo].levantado]: checked ? 'SI' : 'NO',
    }
    onActualizado({ ...registro, datos: datosOptimistas })
    setGuardandoCheck((actual) => new Set(actual).add(registro.id))
    onAviso('')
    try {
      const { data } = await client.patch<RegistroSoporte>(`/soporte/solicitudes-fabrica/${registro.id}/detalle-ans`, {
        tipo,
        se_levanto_ans: checked,
      })
      onActualizado(data)
    } catch (err) {
      onActualizado(registro)
      onAviso(mensajeError(err))
    } finally {
      setGuardandoCheck((actual) => {
        const siguiente = new Set(actual)
        siguiente.delete(registro.id)
        return siguiente
      })
    }
  }

  async function guardarObservacion(registro: RegistroSoporte) {
    if (!puedeActualizar) {
      onAviso('No tienes permiso para actualizar observaciones ANS.')
      return
    }
    const observacion = observaciones[registro.id] ?? ''
    setGuardandoObservacion((actual) => new Set(actual).add(registro.id))
    onAviso('')
    try {
      const { data } = await client.patch<RegistroSoporte>(`/soporte/solicitudes-fabrica/${registro.id}/detalle-ans`, {
        tipo,
        observaciones: observacion,
      })
      onActualizado(data)
      setObservaciones((actuales) => ({ ...actuales, [registro.id]: observacionesAns(data, tipo) }))
    } catch (err) {
      onAviso(mensajeError(err))
    } finally {
      setGuardandoObservacion((actual) => {
        const siguiente = new Set(actual)
        siguiente.delete(registro.id)
        return siguiente
      })
    }
  }

  const totalLevantados = registros.filter((registro) => seLevantoAns(registro, tipo)).length

  return (
    <Tarjeta padding={false}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={abierta}
        className="flex w-full flex-col items-start gap-3 border-b border-slate-200 px-4 py-3 text-left hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-marca">
            <Icono nombre={abierta ? 'chevron-arriba' : 'chevron-abajo'} className="h-3.5 w-3.5" />
            {abierta ? 'Ocultar' : 'Mostrar'}
          </span>
          <span className="truncate text-sm font-semibold text-slate-800">{titulo}</span>
        </div>
        <span className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:justify-end">
          <Chip tono="exito" title="Registros con ANS levantado">
            {totalLevantados} levantados
          </Chip>
          <Chip tono="neutro" title="Total de registros en esta sección">
            {registros.length} registros
          </Chip>
        </span>
      </button>
      {abierta && (
        <TablaScroll plano>
          <table className="tabla">
            <thead>
              <tr>
                <th>Work Order ID</th>
                <th className="text-center">Se levantó ANS</th>
                <th className="min-w-[320px]">Observaciones</th>
                <th>Líder</th>
                <th>Assigned To</th>
                <th>Squad</th>
                <th>Fecha End Assignment Task 30</th>
                <th>{estadoLabel}</th>
              </tr>
            </thead>
            <tbody>
              {registros.length === 0 ? (
                <tr>
                  <td className="p-4 text-center text-slate-500" colSpan={8}>Sin registros</td>
                </tr>
              ) : (
                registros.slice(0, visibles).map((r) => {
                  const levantado = seLevantoAns(r, tipo)
                  return (
                    <tr key={r.id}>
                      <td className="font-medium text-slate-800">{r.datos?.['Work Order ID'] ?? '—'}</td>
                      <td className="text-center">
                        <label className={`inline-flex items-center justify-center gap-2 rounded-lg border px-2 py-1 text-xs font-semibold ${
                          levantado ? 'border-green-200 bg-green-50 text-green-700' : 'border-slate-200 bg-slate-50 text-slate-600'
                        }`}>
                          <input
                            type="checkbox"
                            checked={levantado}
                            disabled={!puedeActualizar || guardandoCheck.has(r.id)}
                            onChange={(event) => void guardarCheck(r, event.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-marca focus:ring-marca"
                          />
                          {guardandoCheck.has(r.id) ? 'Guardando…' : levantado ? 'Sí' : 'No'}
                        </label>
                      </td>
                      <td>
                        <div className="flex min-w-[300px] gap-2">
                          <AreaTexto
                            value={observaciones[r.id] ?? observacionesAns(r, tipo)}
                            onChange={(event) => setObservaciones((actuales) => ({ ...actuales, [r.id]: event.target.value }))}
                            rows={2}
                            readOnly={!puedeActualizar}
                            className="campo-sm min-w-0 flex-1"
                            placeholder={puedeActualizar ? 'Agregar observaciones…' : 'Sin observaciones'}
                          />
                          {puedeActualizar && (
                            <Boton
                              variante="primario"
                              tamano="sm"
                              className="self-start"
                              onClick={() => void guardarObservacion(r)}
                              disabled={guardandoObservacion.has(r.id)}
                            >
                              {guardandoObservacion.has(r.id) ? 'Guardando…' : 'Guardar'}
                            </Boton>
                          )}
                        </div>
                      </td>
                      <td>{r.lider || '—'}</td>
                      <td>{r.datos?.['Assigned To'] || '—'}</td>
                      <td>{r.squad || '—'}</td>
                      <td>{r.datos?.['End Assignment Task 30'] || '—'}</td>
                      <td>{r.datos?.[estadoKey] || '—'}</td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
          {visibles < registros.length && (
            <div className="flex justify-center border-t p-3">
              <Boton
                variante="secundario"
                tamano="sm"
                onClick={() => setVisibles((v) => v + 50)}
              >
                Mostrar más ({registros.length - visibles} restantes)
              </Boton>
            </div>
          )}
        </TablaScroll>
      )}
    </Tarjeta>
  )
}