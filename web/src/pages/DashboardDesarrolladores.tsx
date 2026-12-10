// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useMemo, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { useAuth } from '../context/AuthContext'
import {
  Aviso, BarraFiltros, Boton, EncabezadoPagina, FiltroDesplegable, Icono, Kpi,
} from '../components/ui'
import { COLOR_GRAFICA } from '../components/ui/graficas'
import { anoActualColombia, mesActualColombia } from './asignaciones/anosAsignaciones'
import { formatearHorasAprox, formatearPct } from './asignaciones/carga'
import { anosDisponibles, nombreMes } from './asignaciones/calculoDesarrolladores'
import type { FiltrosDashboard } from './asignaciones/calculoDesarrolladores'
import {
  ListaSinFeature, ListaSinHorasAzure, TablaCargaDesarrolladores, TablaGananciaRequerimientos,
} from './asignaciones/PanelesRequerimientosDesarrolladores'
import ModalCorreosSinPersona from './asignaciones/ModalCorreosSinPersona'
import { useDashboardDesarrolladores } from './asignaciones/useDashboardDesarrolladores'

const MESES_LABELS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

/** Adapta un FiltroDesplegable a selección única: queda el último valor marcado y nunca se vacía. */
function seleccionUnica(
  actual: string, aplicar: (valor: string) => void,
): Dispatch<SetStateAction<Set<string>>> {
  return (accion) => {
    const previo = new Set([actual])
    const siguiente = typeof accion === 'function' ? accion(previo) : accion
    const nuevo = [...siguiente].find((valor) => valor !== actual)
    if (nuevo !== undefined) aplicar(nuevo)
  }
}

export default function DashboardDesarrolladores() {
  const { tienePermiso } = useAuth()
  const puedeVerRequerimientos = tienePermiso('requerimientos.ver')
  const anoActual = useMemo(() => anoActualColombia(), [])
  const [ano, setAno] = useState(anoActual)
  const [mesElegido, setMesElegido] = useState(() => mesActualColombia().slice(5, 7))
  const mes = `${ano}-${mesElegido}`
  const [codigosSc, setCodigosSc] = useState<Set<string>>(new Set())
  const [requerimientos, setRequerimientos] = useState<Set<string>>(new Set())
  const [roles, setRoles] = useState<Set<string>>(new Set())
  const filtros = useMemo<FiltrosDashboard>(
    () => ({ codigosSc, requerimientos, roles }),
    [codigosSc, requerimientos, roles],
  )
  const datos = useDashboardDesarrolladores(mes, filtros)
  const { resumen } = datos
  // Quiénes tienen WO vencidas (mayor a menor) para la nota del KPI; se muestran hasta 4 nombres.
  const conWoVencidas = datos.personas
    .map((p) => ({ nombre: p.nombre, wo: p.carga?.wo_vencidas ?? 0 }))
    .filter((p) => p.wo > 0)
    .sort((a, b) => b.wo - a.wo || a.nombre.localeCompare(b.nombre, 'es'))
  const notaWoVencidas = conWoVencidas.length === 0 ? null : (
    conWoVencidas.slice(0, 4).map((p) => `${p.nombre} (${p.wo})`).join(', ') +
    (conWoVencidas.length > 4 ? ` y ${conWoVencidas.length - 4} más` : '')
  )
  const mesNombre = nombreMes(mes)
  const hayFiltros = codigosSc.size > 0 || requerimientos.size > 0 || roles.size > 0
  const azureListo = !datos.cargandoAzure && !datos.errorAzure
  const [verCorreosSinPersona, setVerCorreosSinPersona] = useState(false)

  function limpiarFiltros() {
    setCodigosSc(new Set())
    setRequerimientos(new Set())
    setRoles(new Set())
  }

  return (
    <div className="min-w-0">
      <EncabezadoPagina
        titulo="Desarrolladores"
        icono={<Icono nombre="personas" />}
        descripcion="Horas trabajadas en Azure DevOps (todas las tareas del mes, con y sin Feature) y ganancia por requerimiento"
      />
      <div className="pagina space-y-5">
        <BarraFiltros titulo="Año, mes, rol, código SC y requerimiento">
          <FiltroDesplegable
            label="Año" icono={<Icono nombre="calendario" />}
            opciones={anosDisponibles(anoActual, ano)}
            activos={new Set([ano])}
            setActivos={seleccionUnica(ano, setAno)}
          />
          <FiltroDesplegable
            label="Mes" icono={<Icono nombre="calendario" />}
            opciones={MESES_LABELS}
            activos={new Set([String(Number(mesElegido))])}
            setActivos={seleccionUnica(String(Number(mesElegido)), (valor) => setMesElegido(valor.padStart(2, '0')))}
            esMes anchoPanel="240px"
          />
          <FiltroDesplegable label="Rol" opciones={datos.opcionesRoles} activos={roles} setActivos={setRoles} />
          <FiltroDesplegable label="Código SC" opciones={datos.opcionesCodigosSc} activos={codigosSc} setActivos={setCodigosSc} anchoPanel="220px" />
          <FiltroDesplegable label="Requerimiento" opciones={datos.opcionesRequerimientos} activos={requerimientos} setActivos={setRequerimientos} anchoPanel="320px" />
          {hayFiltros && (
            <Boton variante="fantasma" tamano="sm" onClick={limpiarFiltros}>Limpiar filtros</Boton>
          )}
        </BarraFiltros>

        {datos.cargando ? (
          <div role="status"><Aviso>Cargando la carga del equipo de {mesNombre}…</Aviso></div>
        ) : datos.errores.length > 0 ? (
          <div role="alert">
            <Aviso tono="error">
              <p>No fue posible cargar: {datos.errores.join(', ')}.</p>
              <p>No se muestran cifras parciales. Recarga la página para reintentar.</p>
            </Aviso>
          </div>
        ) : datos.todas.length === 0 ? (
          <div role="status">
            <Aviso>No hay personas activas con rol operativo en la aplicación activa.</Aviso>
          </div>
        ) : (
          <>
            {azureListo && datos.personas.length === 0 ? (
              <div role="status"><Aviso>Ninguna persona cumple los filtros seleccionados.</Aviso></div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Kpi rotulo="Personas" valor={resumen.personas} acento={COLOR_GRAFICA.serie} nota={hayFiltros ? `de ${datos.todas.length} en total` : 'activas con rol operativo'} />
                  <Kpi
                    rotulo="Horas trabajadas (Azure)"
                    acento={COLOR_GRAFICA.serie}
                    valor={azureListo
                      ? `${formatearHorasAprox(resumen.horasAzure)} / ${formatearHorasAprox(resumen.capacidadHoras)} h`
                      : datos.cargandoAzure ? 'Cargando…' : 'Sin datos'}
                    nota={!azureListo
                      ? (datos.cargandoAzure ? 'consultando Azure DevOps' : 'error al consultar Azure DevOps')
                      : resumen.capacidadHoras > 0
                        ? `${formatearPct((resumen.horasAzure / resumen.capacidadHoras) * 100)}% de la capacidad`
                        : 'sin capacidad registrada'}
                  />
                  <Kpi
                    rotulo="WO vencidas" valor={resumen.woVencidas}
                    nota={(
                      <>
                        {notaWoVencidas && <span className="block font-medium text-red-700" title={conWoVencidas.map((p) => `${p.nombre} (${p.wo})`).join(', ')}>{notaWoVencidas}</span>}
                        <span className="block">
                          {datos.woSinPersona ? `${datos.woSinPersona} WO sin persona asignada` : 'fecha programada de fin ya pasó'}
                        </span>
                      </>
                    )}
                    acento={resumen.woVencidas > 0 ? COLOR_GRAFICA.malo : COLOR_GRAFICA.ok}
                  />
                </div>

                {!azureListo && (
                  datos.cargandoAzure ? (
                    <div role="status"><Aviso>Cargando horas de Azure DevOps de {mesNombre}…</Aviso></div>
                  ) : (
                    <div role="alert">
                      <Aviso tono="error">{datos.errorAzure}. No se muestran cifras mezcladas; recarga la página para reintentar.</Aviso>
                    </div>
                  )
                )}

                {azureListo && datos.correosSinPersona.correos > 0 && (
                  <Aviso>
                    {datos.correosSinPersona.correos} correo{datos.correosSinPersona.correos === 1 ? '' : 's'} de Azure DevOps
                    con {formatearHorasAprox(datos.correosSinPersona.horas)} h en {mesNombre} no
                    corresponde{datos.correosSinPersona.correos === 1 ? '' : 'n'} a ninguna persona de la aplicación activa
                    y no se incluye{datos.correosSinPersona.correos === 1 ? '' : 'n'} en estas cifras.{' '}
                    <button
                      type="button" className="enlace-accion"
                      data-analytics-id="dashboard_desarrolladores.ver_correos_sin_persona"
                      onClick={() => setVerCorreosSinPersona(true)}
                    >
                      Ver
                    </button>
                  </Aviso>
                )}
                <ModalCorreosSinPersona
                  abierto={verCorreosSinPersona && azureListo}
                  onCerrar={() => setVerCorreosSinPersona(false)}
                  datos={datos.correosSinPersona} mes={mes} mesNombre={mesNombre}
                />

                {azureListo && (
                  <>
                    <TablaCargaDesarrolladores filas={datos.cargaDesarrolladores} mes={mes} mesNombre={mesNombre} />
                    <TablaGananciaRequerimientos filas={datos.gananciaRequerimientos} total={datos.totalGanancia} mesNombre={mesNombre} />
                  </>
                )}

                <div className="grid gap-6 xl:grid-cols-2">
                  {azureListo && <ListaSinHorasAzure personas={datos.personasSinHorasAzure} mesNombre={mesNombre} />}
                  <ListaSinFeature requerimientos={datos.sinFeature} puedeVerRequerimientos={puedeVerRequerimientos} />
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
