// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { analitica } from '../analitica'
import client from '../api/client'
import Modal from '../components/Modal'
import { useAuth } from '../context/AuthContext'
import type { Aplicacion } from '../types'
import { AreaTexto, Boton, Campo, EncabezadoPagina, Interruptor, cx } from '../components/ui'

function contarIteraciones(valor: string | null | undefined): number {
  if (!valor) return 0
  return valor
    .split(/[\n;]/)
    .map((parte) => parte.trim())
    .filter(Boolean).length
}

export default function AdminAplicaciones() {
  const { usuario, tienePermiso } = useAuth()
  const puedeCrear = tienePermiso('aplicaciones.crear')
  const puedeEditar = tienePermiso('aplicaciones.editar')
  const [apps, setApps] = useState<Aplicacion[]>([])
  const [busqueda, setBusqueda] = useState('')
  const [modalCreacionAbierto, setModalCreacionAbierto] = useState(false)
  const [codigo, setCodigo] = useState('')
  const [nombre, setNombre] = useState('')
  const [iteraciones, setIteraciones] = useState('')
  const [errorCreacion, setErrorCreacion] = useState('')
  const [modalEdicionAbierto, setModalEdicionAbierto] = useState(false)
  const [aplicacionEdicion, setAplicacionEdicion] = useState<Aplicacion | null>(null)
  const [nombreEdicion, setNombreEdicion] = useState('')
  const [iteracionesEdicion, setIteracionesEdicion] = useState('')
  const [errorEdicion, setErrorEdicion] = useState('')

  function cargar(): void {
    void client.get<Aplicacion[]>('/aplicaciones').then((r) => {
      const todas = r.data
      const adminSinSquads = usuario?.rol === 'admin_app' && (usuario.aplicaciones_codigos?.length ?? 0) === 0
      // admin_app solo ve sus propios squads
      if (tienePermiso('*') || usuario?.rol === 'superadmin' || adminSinSquads) {
        setApps(todas)
      } else {
        setApps(todas.filter((a) => usuario?.aplicaciones_codigos.includes(a.codigo)))
      }
    })
  }

  useEffect(() => {
    cargar()
  }, [])

  const appsFiltradas = useMemo(() => {
    const texto = busqueda.trim().toLowerCase()
    if (!texto) return apps
    return apps.filter(
      (a) => a.codigo.toLowerCase().includes(texto) || a.nombre.toLowerCase().includes(texto),
    )
  }, [apps, busqueda])

  function abrirModal(): void {
    setErrorCreacion('')
    setModalCreacionAbierto(true)
  }

  function cerrarModal(): void {
    setModalCreacionAbierto(false)
    setCodigo('')
    setNombre('')
    setIteraciones('')
    setErrorCreacion('')
  }

  function abrirEdicion(app: Aplicacion): void {
    setAplicacionEdicion(app)
    setNombreEdicion(app.nombre)
    setIteracionesEdicion(app.iteraciones ?? '')
    setErrorEdicion('')
    setModalEdicionAbierto(true)
  }

  function cerrarEdicion(): void {
    setModalEdicionAbierto(false)
    setAplicacionEdicion(null)
    setNombreEdicion('')
    setIteracionesEdicion('')
    setErrorEdicion('')
  }

  async function crear(e: FormEvent): Promise<void> {
    e.preventDefault()
    setErrorCreacion('')
    const confirmarFormulario = analitica.prepararEnvioFormulario('aplicacion_crear')
    try {
      await client.post('/aplicaciones', { codigo, nombre, descripcion: '', iteraciones })
      confirmarFormulario()
      setCodigo('')
      setNombre('')
      setIteraciones('')
      setModalCreacionAbierto(false)
      cargar()
    } catch (err) {
      const detalle = (err as { response?: { data?: { detail?: string } } }).response?.data?.detail
      setErrorCreacion(detalle ?? 'No fue posible crear el squad')
    }
  }

  async function guardarEdicion(e: FormEvent): Promise<void> {
    e.preventDefault()
    if (!aplicacionEdicion) return
    setErrorEdicion('')
    const confirmarFormulario = analitica.prepararEnvioFormulario('aplicacion_editar')
    try {
      await client.put(`/aplicaciones/${encodeURIComponent(aplicacionEdicion.codigo)}`, {
        nombre: nombreEdicion,
        iteraciones: iteracionesEdicion,
      })
      confirmarFormulario()
      cerrarEdicion()
      cargar()
    } catch (err) {
      const detalle = (err as { response?: { data?: { detail?: string } } }).response?.data?.detail
      setErrorEdicion(detalle ?? 'No fue posible editar el squad')
    }
  }

  async function alternarEstado(app: Aplicacion): Promise<void> {
    await client.patch(`/aplicaciones/${app.codigo}/estado`, { activa: !app.activa })
    cargar()
  }

  return (
    <div>
      <EncabezadoPagina
        titulo="Administración de squads"
        acciones={
          <div className="flex items-center gap-2">
            <Campo data-analytics-id="aplicaciones.buscar"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por código o nombre…"
              compacto
              className="w-56"
            />
            {puedeCrear && (
              <Boton data-analytics-id="aplicaciones.nuevo" variante="primario" onClick={abrirModal}>
                + Nuevo squad
              </Boton>
            )}
          </div>
        }
      />

      <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
        {appsFiltradas.map((app) => {
          const totalIteraciones = contarIteraciones(app.iteraciones)
          return (
            <div
              key={app.codigo}
              className={cx(
                'rounded-lg border border-l-4 bg-white p-3 shadow-sm',
                app.activa ? 'border-l-emerald-500' : 'border-l-slate-300',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <b className="block truncate text-sm font-semibold text-slate-800">{app.nombre}</b>
                  <p className="mt-0.5 truncate font-mono text-xs text-slate-400">{app.codigo}</p>
                  {totalIteraciones > 0 && (
                    <p
                      className="mt-1 truncate text-xs text-slate-500"
                      title={app.iteraciones || undefined}
                    >
                      {totalIteraciones} {totalIteraciones === 1 ? 'iteración' : 'iteraciones'}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {puedeEditar && (
                    <Boton data-analytics-id="aplicaciones.editar"
                      variante="fantasma"
                      tamano="sm"
                      onClick={() => abrirEdicion(app)}
                      aria-label={`Editar squad ${app.codigo}`}
                      title="Editar squad"
                      className="px-2"
                    >
                      Editar
                    </Boton>
                  )}
                  <Interruptor data-analytics-id="aplicaciones.estado"
                    activo={app.activa}
                    etiquetaActivo="Desactivar squad"
                    etiquetaInactivo="Activar squad"
                    disabled={!puedeEditar}
                    onClick={() => alternarEstado(app)}
                  />
                </div>
              </div>
            </div>
          )
        })}
        {appsFiltradas.length === 0 && (
          <p className="col-span-full p-4 text-center text-sm text-slate-400">
            {busqueda ? 'Ningún squad coincide con la búsqueda.' : 'No hay squads registrados.'}
          </p>
        )}
      </div>

      <Modal titulo="Nuevo squad" abierto={modalCreacionAbierto} onCerrar={cerrarModal}>
        <form data-analytics-form="aplicacion_crear" onSubmit={crear} className="space-y-3">
          {errorCreacion && <div className="aviso aviso-error">{errorCreacion}</div>}
          <Campo data-analytics-id="aplicaciones.codigo"
            etiqueta="Código"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            required
            placeholder="bi"
            className="w-full"
          />
          <Campo data-analytics-id="aplicaciones.nombre"
            etiqueta="Nombre"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            required
            placeholder="Business Intelligence"
            className="w-full"
          />
          <AreaTexto data-analytics-id="aplicaciones.iteraciones"
            etiqueta="Iteraciones"
            value={iteraciones}
            onChange={(e) => setIteraciones(e.target.value)}
            placeholder="Proyecto\Squad\Sprint"
            rows={5}
            wrap="off"
            className="w-full whitespace-pre overflow-x-auto font-mono text-xs"
          />
          <p className="-mt-2 text-xs text-slate-400">
            Escribe una ruta por línea o sepáralas con punto y coma (;).
          </p>
          <Boton data-analytics-id="aplicaciones.crear" variante="primario" type="submit" bloque>
            Crear squad
          </Boton>
          <p className="text-xs text-slate-400">
            Al crear un squad se provisiona su estructura base (categorías, estados,
            configuración) sin copiar datos de negocio.
          </p>
        </form>
      </Modal>

      <Modal titulo="Editar squad" abierto={modalEdicionAbierto} onCerrar={cerrarEdicion}>
        <form data-analytics-form="aplicacion_editar" onSubmit={guardarEdicion} className="space-y-3">
          {errorEdicion && <div className="aviso aviso-error">{errorEdicion}</div>}
          <Campo
            etiqueta="Código"
            value={aplicacionEdicion?.codigo ?? ''}
            readOnly
            className="w-full bg-slate-50 font-mono text-slate-500"
          />
          <Campo data-analytics-id="aplicaciones.editar_nombre"
            etiqueta="Nombre"
            value={nombreEdicion}
            onChange={(e) => setNombreEdicion(e.target.value)}
            required
            className="w-full"
          />
          <AreaTexto data-analytics-id="aplicaciones.editar_iteraciones"
            etiqueta="Iteraciones"
            value={iteracionesEdicion}
            onChange={(e) => setIteracionesEdicion(e.target.value)}
            placeholder="Proyecto\Squad\Sprint"
            rows={7}
            wrap="off"
            className="w-full whitespace-pre overflow-x-auto font-mono text-xs"
          />
          <p className="-mt-2 text-xs text-slate-400">
            Escribe una ruta por línea o sepáralas con punto y coma (;).
          </p>
          <Boton data-analytics-id="aplicaciones.guardar" variante="primario" type="submit" bloque>
            Guardar cambios
          </Boton>
        </form>
      </Modal>
    </div>
  )
}
