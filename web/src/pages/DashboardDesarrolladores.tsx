// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import {
  Aviso, BarraFiltros, Boton, EncabezadoPagina, FiltroDesplegable, Icono, Kpi, Selector,
} from '../components/ui'
import { COLOR_GRAFICA } from '../components/ui/graficas'
import { anoActualColombia, mesActualColombia } from './asignaciones/anosAsignaciones'
import { ETIQUETA_NIVEL, formatearHorasAprox, formatearPct } from './asignaciones/carga'
import { mesesDisponibles, nombreMes } from './asignaciones/calculoDesarrolladores'
import type { FiltrosDashboard } from './asignaciones/calculoDesarrolladores'
import { GraficaCargaPorGrupo, GraficaDistribucionHoras } from './asignaciones/GraficasCargaDesarrolladores'
import { ListasSobrecargaHolgura } from './asignaciones/ListasCargaDesarrolladores'
import { ListaSinFeature, ListaSinHorasAzure, TablaGananciaRequerimientos } from './asignaciones/PanelesRequerimientosDesarrolladores'
import { useDashboardDesarrolladores } from './asignaciones/useDashboardDesarrolladores'
import { CLAVE_FILTROS_ASIGNACIONES } from './asignaciones/useFiltrosAsignaciones'

const OPCIONES_NIVEL = Object.values(ETIQUETA_NIVEL)

export default function DashboardDesarrolladores() {
  const navegar = useNavigate()
  const { tienePermiso } = useAuth()
  const puedeVerAsignaciones = tienePermiso('asignaciones.ver')
  const puedeVerRequerimientos = tienePermiso('requerimientos.ver')
  const mesActual = useMemo(() => mesActualColombia(), [])
  const [mes, setMes] = useState(mesActual)
  const [codigosSc, setCodigosSc] = useState<Set<string>>(new Set())
  const [requerimientos, setRequerimientos] = useState<Set<string>>(new Set())
  const [roles, setRoles] = useState<Set<string>>(new Set())
  const [niveles, setNiveles] = useState<Set<string>>(new Set())
  const filtros = useMemo<FiltrosDashboard>(
    () => ({ codigosSc, requerimientos, roles, niveles }),
    [codigosSc, requerimientos, roles, niveles],
  )
  const datos = useDashboardDesarrolladores(mes, filtros)
  const { resumen } = datos
  const mesNombre = nombreMes(mes)
  const hayFiltros = codigosSc.size > 0 || requerimientos.size > 0 || roles.size > 0 || niveles.size > 0
  const azureListo = !datos.cargandoAzure && !datos.errorAzure

  // Abre Asignaciones (pestaña Por Personas) con la persona y el mes elegidos: esa pantalla
  // lee sus filtros de sessionStorage al montarse.
  const abrirPersona = useCallback((personaId: string) => {
    if (!puedeVerAsignaciones) return
    try {
      const crudo = window.sessionStorage.getItem(CLAVE_FILTROS_ASIGNACIONES)
      const previos = crudo ? (JSON.parse(crudo) as Record<string, unknown>) : {}
      window.sessionStorage.setItem(
        CLAVE_FILTROS_ASIGNACIONES,
        JSON.stringify({ ...previos, vista: 'personas', persona: personaId, mes, anos: previos.anos ?? [anoActualColombia()] }),
      )
    } catch {
      // Sin sessionStorage solo se pierde el filtro por persona: igual se abre Asignaciones.
    }
    navegar('/asignaciones')
  }, [mes, navegar, puedeVerAsignaciones])

  const alAbrirPersona = puedeVerAsignaciones ? abrirPersona : () => undefined

  function limpiarFiltros() {
    setCodigosSc(new Set())
    setRequerimientos(new Set())
    setRoles(new Set())
    setNiveles(new Set())
  }

  return (
    <div className="min-w-0">
      <EncabezadoPagina
        titulo="Desarrolladores"
        icono={<Icono nombre="grafico-barras" />}
        descripcion="Carga del equipo, horas comprometidas y avance en Azure DevOps de la aplicación activa"
        acciones={(
          <Boton data-analytics-id="dashboard_desarrolladores.recargar" onClick={datos.recargar} disabled={datos.cargando}>
            Actualizar
          </Boton>
        )}
      />
      <div className="pagina space-y-5">
        <BarraFiltros titulo="Mes, rol, nivel de carga, código SC y requerimiento">
          <Selector
            etiqueta="Mes" value={mes} data-analytics-id="dashboard_desarrolladores.mes"
            onChange={(evento) => setMes(evento.target.value)}
          >
            {mesesDisponibles(mesActual, mes).map((valor) => (
              <option key={valor} value={valor}>{nombreMes(valor)}</option>
            ))}
          </Selector>
          <FiltroDesplegable label="Rol" opciones={datos.opcionesRoles} activos={roles} setActivos={setRoles} />
          <FiltroDesplegable label="Nivel de carga" opciones={OPCIONES_NIVEL} activos={niveles} setActivos={setNiveles} />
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
              <p>No se muestran cifras parciales. Usa «Actualizar» para reintentar.</p>
            </Aviso>
          </div>
        ) : datos.todas.length === 0 ? (
          <div role="status">
            <Aviso>No hay personas activas con carga calculada para {mesNombre} en la aplicación activa.</Aviso>
          </div>
        ) : (
          <>
            <Aviso>
              <p><strong>{mesNombre}.</strong> Carga = % de la capacidad del mes ocupado por requerimientos activos,
                trabajo sin requerimiento y WO de soporte (misma cifra que Asignaciones). Se excluyen personas inactivas y el rol LT_EPM.</p>
              <p>Carga promedio: promedio simple de las personas filtradas. Horas trabajadas = completed_work de Azure DevOps en el mes
                en las Features de sus requerimientos activos (cruce por correo); la capacidad sale de la carga.                 Con los filtros de código SC y requerimiento se
                                muestran las personas asignadas a esos requerimientos.</p>
            </Aviso>

            {datos.personas.length === 0 ? (
              <div role="status"><Aviso>Ninguna persona cumple los filtros seleccionados.</Aviso></div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
                  <Kpi rotulo="Personas" valor={resumen.personas} nota={hayFiltros ? `de ${datos.todas.length} en total` : 'activas con carga'} />
                  <Kpi
                    rotulo="Carga promedio" valor={`${formatearPct(resumen.cargaPromedio)}%`}
                    nota="promedio simple por persona"
                    acento={resumen.cargaPromedio > 100 ? COLOR_GRAFICA.malo : resumen.cargaPromedio >= 90 ? COLOR_GRAFICA.alerta : undefined}
                  />
                  <Kpi
                    rotulo="En sobrecarga" valor={resumen.enSobrecarga}
                    nota="por encima del 100 % de su capacidad"
                    acento={resumen.enSobrecarga > 0 ? COLOR_GRAFICA.malo : undefined}
                  />
                  <Kpi
                    rotulo="Horas trabajadas (Azure)"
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
                    nota={datos.woSinPersona ? `${datos.woSinPersona} WO sin persona asignada` : 'fecha programada de fin ya pasó'}
                    acento={resumen.woVencidas > 0 ? COLOR_GRAFICA.malo : undefined}
                  />
                </div>

                {!azureListo && (
                  datos.cargandoAzure ? (
                    <div role="status"><Aviso>Cargando horas de Azure DevOps de {mesNombre}…</Aviso></div>
                  ) : (
                    <div role="alert">
                      <Aviso tono="error">{datos.errorAzure}. No se muestran cifras mezcladas; usa «Actualizar» para reintentar.</Aviso>
                    </div>
                  )
                )}

                <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2">
                  {azureListo && <GraficaDistribucionHoras resumen={resumen} mesNombre={mesNombre} />}
                  <GraficaCargaPorGrupo titulo="Carga promedio por rol" grupos={datos.porRol} />
                </div>

                <ListasSobrecargaHolgura personas={datos.personas} alAbrirPersona={alAbrirPersona} />

                {azureListo && <ListaSinHorasAzure personas={datos.personasSinHorasAzure} mesNombre={mesNombre} />}

                <ListaSinFeature requerimientos={datos.sinFeature} puedeVerRequerimientos={puedeVerRequerimientos} />

                {azureListo && (
                  <TablaGananciaRequerimientos filas={datos.gananciaRequerimientos} total={datos.totalGanancia} mesNombre={mesNombre} />
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
