// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useState } from 'react'
import type { FormEvent } from 'react'
import client from '../../api/client'
import { mensajeError } from '../../api/hooks'
import { Aviso, Boton, Campo, Selector } from '../../components/ui'
import { TIPOS_COSTO } from '../../constantes'
import { useAplicacion } from '../../context/AplicacionContext'
import type { Persona, Requerimiento } from '../../types'
import { useCambiarSquad } from './useCambiarSquad'
import type { CamposRequerimiento } from './useRequerimientoDetalle'

/** Id del `<form>`; el botón "Guardar cambios" del encabezado lo referencia
 * con el atributo HTML `form` para poder vivir fuera del propio formulario. */
export const ID_FORMULARIO_DATOS_GENERALES = 'formulario-datos-generales'

/**
 * Campo "ID de Azure (Hitss)" con guardado propio (PATCH independiente del
 * `guardar()` general del formulario), para que quien solo tenga
 * `requerimientos.id_azure_hitss.editar` (sin `requerimientos.editar`) pueda
 * editarlo sin pasar por el botón "Guardar cambios" (gateado por el permiso
 * general, que le devolvería 403).
 */
function CampoIdAzureHitss({
  reqId,
  valorInicial,
  puedeEditar,
  onGuardado,
}: {
  reqId: string
  valorInicial: number | null
  puedeEditar: boolean
  onGuardado: () => void
}) {
  const [valor, setValor] = useState(valorInicial != null ? String(valorInicial) : '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  if (!puedeEditar) {
    return (
      <label className="text-sm">
        <span className="mb-1 block text-slate-600">ID de Azure (Hitss)</span>
        <Campo
          value={valorInicial != null ? String(valorInicial) : ''}
          type="number" disabled
          placeholder="ID del work item en Azure DevOps"
          className="w-full" />
      </label>
    )
  }

  const valorGuardado = valorInicial != null ? String(valorInicial) : ''
  const modificado = valor !== valorGuardado

  async function guardar(): Promise<void> {
    setGuardando(true)
    setError('')
    try {
      const nuevoValor = valor.trim() ? Number(valor) : null
      await client.patch(`/requerimientos/${reqId}/id-azure-hitss`, { id_azure_hitss: nuevoValor })
      setValor(nuevoValor != null ? String(nuevoValor) : '')
      onGuardado()
    } catch (err) {
      setError(mensajeError(err))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <label className="text-sm">
      <span className="mb-1 block text-slate-600">ID de Azure (Hitss)</span>
      <div className="flex items-center gap-2">
        <Campo data-analytics-id="requerimiento.id_azure"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          type="number"
          placeholder="ID del work item en Azure DevOps"
          className="w-full" />
        {modificado && (
          <Boton data-analytics-id="requerimiento.guardar_azure" variante="secundario" tamano="sm" onClick={guardar} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        )}
      </div>
      {error && <Aviso tono="error" className="mt-1">{error}</Aviso>}
    </label>
  )
}

/**
 * Campo "Analista de requerimientos" con guardado propio (PATCH independiente
 * del `guardar()` general del formulario), para que quien solo tenga
 * `requerimientos.analista.editar` (sin `requerimientos.editar`) pueda
 * editarlo sin pasar por el botón "Guardar cambios" (gateado por el permiso
 * general, que le devolvería 403). Mismo patrón que `CampoIdAzureHitss`.
 *
 * Quien sí tiene `requerimientos.editar` sigue viendo el selector tal como
 * antes: ligado al estado compartido del formulario y guardado junto con el
 * resto por "Guardar cambios" (sin cambios de comportamiento para ese caso).
 */
function CampoAnalistaRequerimientos({
  reqId,
  valorSeleccionado,
  onCambiarSeleccion,
  valorPersistido,
  squadId,
  analistas,
  personas,
  personasSquad,
  analistaAsignado,
  puedeEditarReq,
  puedeEditarAnalista,
  onGuardado,
}: {
  reqId: string
  valorSeleccionado: string
  onCambiarSeleccion: (id: string) => void
  valorPersistido: string | null
  squadId: string
  analistas: Persona[]
  personas: Persona[]
  personasSquad: Persona[]
  analistaAsignado: Persona | null
  puedeEditarReq: boolean
  puedeEditarAnalista: boolean
  onGuardado: () => void
}) {
  const [valor, setValor] = useState(valorPersistido ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  function opcionActual(id: string): string {
    return personas.find((p) => p.id === id)?.nombre
      ?? personasSquad.find((p) => p.id === id)?.nombre
      ?? analistaAsignado?.nombre
      ?? id
  }

  // Permiso completo: selector ligado al estado compartido del formulario,
  // se guarda junto con el resto de "Datos generales" (sin botón propio).
  if (puedeEditarReq) {
    return (
      <label className="text-sm">
        <span className="mb-1 block text-slate-600">Analista de requerimientos</span>
        <Selector data-analytics-id="requerimiento.analista" value={valorSeleccionado} onChange={(e) => onCambiarSeleccion(e.target.value)}
          disabled={!squadId}
          className="w-full">
          <option value="">{squadId ? '— Seleccionar —' : 'Elige un squad primero'}</option>
          {valorSeleccionado && !analistas.some((p) => p.id === valorSeleccionado) && (
            <option value={valorSeleccionado}>{opcionActual(valorSeleccionado)}</option>
          )}
          {analistas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </Selector>
      </label>
    )
  }

  if (!puedeEditarAnalista) {
    return (
      <label className="text-sm">
        <span className="mb-1 block text-slate-600">Analista de requerimientos</span>
        <Campo value={valorPersistido ? opcionActual(valorPersistido) : '—'} disabled className="w-full" />
      </label>
    )
  }

  const modificado = valor !== (valorPersistido ?? '')

  async function guardar(): Promise<void> {
    setGuardando(true)
    setError('')
    try {
      await client.patch(`/requerimientos/${reqId}/analista`, { analista_requerimientos_id: valor || null })
      onGuardado()
    } catch (err) {
      setError(mensajeError(err))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <label className="text-sm">
      <span className="mb-1 block text-slate-600">Analista de requerimientos</span>
      <div className="flex items-center gap-2">
        <Selector data-analytics-id="requerimiento.analista" value={valor} onChange={(e) => setValor(e.target.value)}
          disabled={!squadId}
          className="w-full">
          <option value="">{squadId ? '— Seleccionar —' : 'Elige un squad primero'}</option>
          {valor && !analistas.some((p) => p.id === valor) && (
            <option value={valor}>{opcionActual(valor)}</option>
          )}
          {analistas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </Selector>
        {modificado && (
          <Boton data-analytics-id="requerimiento.guardar_analista" variante="secundario" tamano="sm" onClick={guardar} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        )}
      </div>
      {error && <Aviso tono="error" className="mt-1">{error}</Aviso>}
    </label>
  )
}

/**
 * Squad editable solo para administradores (`superadmin` / `admin_app`): acción
 * propia (POST cambiar-squad), NO viaja con "Guardar cambios". Elegir un destino
 * distinto abre una confirmación en la página antes de mover.
 */
function CampoSquad({ req, nombreActual }: { req: Requerimiento; nombreActual: string }) {
  const { aplicaciones } = useAplicacion()
  const origen = req.aplicacion_id
  const { cambiarSquad, guardando, error, limpiarError } = useCambiarSquad(req.id, origen)
  const [destino, setDestino] = useState('')
  const nombreDestino = aplicaciones.find((a) => a.codigo === destino)?.nombre ?? destino

  function elegir(codigo: string): void {
    limpiarError()
    setDestino(codigo === origen ? '' : codigo)
  }

  return (
    <>
      <label className="text-sm">
        <span className="mb-1 block text-slate-600">Squad</span>
        <Selector data-analytics-id="requerimiento.squad" value={destino || origen}
          onChange={(e) => elegir(e.target.value)} disabled={guardando} className="w-full">
          {!aplicaciones.some((a) => a.codigo === origen) && (
            <option value={origen}>{nombreActual}</option>
          )}
          {aplicaciones.map((a) => <option key={a.codigo} value={a.codigo}>{a.nombre}</option>)}
        </Selector>
      </label>
      {(destino || error) && (
        <div className="sm:col-span-2" role="alert">
          <Aviso tono={error ? 'error' : 'alerta'}>
            <div className="space-y-2">
              {destino && (
                <>
                  <p>
                    <strong>¿Mover este requerimiento al squad {nombreDestino}?</strong>{' '}
                    Pasará al squad destino con su historial y sus estimaciones. El líder técnico
                    (LT HITSS) y el líder técnico EPM se conservan; Scrum y analista de
                    requerimientos se limpiarán si no pertenecen al squad destino.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Boton data-analytics-id="requerimiento.mover_squad" type="button" variante="primario" tamano="sm"
                      disabled={guardando} onClick={() => void cambiarSquad(destino)}>
                      {guardando ? 'Moviendo…' : `Mover a ${nombreDestino}`}
                    </Boton>
                    <Boton data-analytics-id="requerimiento.cancelar_mover_squad" type="button" variante="secundario" tamano="sm"
                      disabled={guardando} onClick={() => elegir(origen)}>
                      Cancelar
                    </Boton>
                  </div>
                </>
              )}
              {error && <p>{error}</p>}
            </div>
          </Aviso>
        </div>
      )}
    </>
  )
}

interface Props {
  campos: CamposRequerimiento
  req: Requerimiento
  puedeCambiarSquad: boolean
  puedeEditarReq: boolean
  puedeEditarIdAzure: boolean
  onGuardadoIdAzure: () => void
  puedeEditarAnalista: boolean
  onGuardadoAnalista: () => void
  resolverNombreSquad: (id: string) => string
  ltHitss: Persona[]
  ltEpm: Persona[]
  scrums: Persona[]
  analistas: Persona[]
  personas: Persona[]
  personasSquad: Persona[]
  scrumAsignado: Persona | null
  analistaAsignado: Persona | null
  onSubmit: (e: FormEvent) => void
}

export default function SeccionDatosGenerales({
  campos,
  req,
  puedeCambiarSquad,
  puedeEditarReq,
  puedeEditarIdAzure,
  onGuardadoIdAzure,
  puedeEditarAnalista,
  onGuardadoAnalista,
  resolverNombreSquad,
  ltHitss,
  ltEpm,
  scrums,
  analistas,
  personas,
  personasSquad,
  scrumAsignado,
  analistaAsignado,
  onSubmit,
}: Props) {
  const { valores, actualizar } = campos

  return (
    <form data-analytics-form="requerimiento_general" id={ID_FORMULARIO_DATOS_GENERALES} onSubmit={onSubmit} className="tarjeta tarjeta-pad">
      <h2 className="etiqueta-sup mb-3">
        Datos generales
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
      {/* `display: contents` saca al fieldset del flujo del grid (sus hijos
          participan directamente en las columnas, como si no existiera
          visualmente) sin anular el `disabled` HTML, que sigue aplicando a
          todos sus descendientes. Así el campo de ID de Azure, que vive
          fuera de este fieldset, puede tener su propio permiso/guardado. */}
      <fieldset disabled={!puedeEditarReq} style={{ display: 'contents' }}>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Código SC</span>
          <Campo data-analytics-id="requerimiento.codigo_sc" value={valores.codigoSc} onChange={(e) => actualizar('codigoSc', e.target.value)} required
            className="w-full" />
        </label>
        <label className="text-sm sm:col-span-2">
          <span className="mb-1 block text-slate-600">Nombre de acta</span>
          <Campo data-analytics-id="requerimiento.nombre_acta" value={valores.nombreActa} onChange={(e) => actualizar('nombreActa', e.target.value)}
            className="w-full" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Tipo de costo</span>
          <Selector data-analytics-id="requerimiento.tipo_costo" value={valores.tipoCosto} onChange={(e) => actualizar('tipoCosto', e.target.value)}
            className="w-full">
            {TIPOS_COSTO.map((t) => <option key={t} value={t}>{t}</option>)}
          </Selector>
        </label>
        {puedeCambiarSquad ? (
          <CampoSquad req={req} nombreActual={resolverNombreSquad(valores.squadId)} />
        ) : (
          <label className="text-sm">
            <span className="mb-1 block text-slate-600">Squad</span>
            {/* Solo lectura para quien no es administrador.
                Muestra el nombre resuelto (importados: id→nombre, manuales: codigo→nombre) */}
            <div className="rounded border bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">
              {resolverNombreSquad(valores.squadId)}
            </div>
          </label>
        )}
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Líder técnico</span>
          <Selector data-analytics-id="requerimiento.lt_hitss" value={valores.ltHitssId} onChange={(e) => actualizar('ltHitssId', e.target.value)}
            className="w-full">
            <option value="">— Seleccionar —</option>
            {valores.ltHitssId && !ltHitss.some((p) => p.id === valores.ltHitssId) && (
              <option value={valores.ltHitssId}>
                {personas.find((p) => p.id === valores.ltHitssId)?.nombre
                  ?? personasSquad.find((p) => p.id === valores.ltHitssId)?.nombre
                  ?? valores.ltHitssId}
              </option>
            )}
            {ltHitss.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </Selector>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Líder técnico EPM</span>
          <Selector data-analytics-id="requerimiento.lt_epm" value={valores.ltEpmId} onChange={(e) => actualizar('ltEpmId', e.target.value)}
            className="w-full">
            <option value="">— Seleccionar —</option>
            {valores.ltEpmId && !ltEpm.some((p) => p.id === valores.ltEpmId) && (
              <option value={valores.ltEpmId}>
                {personas.find((p) => p.id === valores.ltEpmId)?.nombre
                  ?? personasSquad.find((p) => p.id === valores.ltEpmId)?.nombre
                  ?? valores.ltEpmId}
              </option>
            )}
            {ltEpm.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </Selector>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Scrum</span>
          <Selector data-analytics-id="requerimiento.scrum" value={valores.scrumId} onChange={(e) => actualizar('scrumId', e.target.value)}
            disabled={!valores.squadId}
            className="w-full">
            <option value="">{valores.squadId ? '— Seleccionar —' : 'Elige un squad primero'}</option>
            {valores.scrumId && !scrums.some((p) => p.id === valores.scrumId) && (
              <option value={valores.scrumId}>
                {personas.find((p) => p.id === valores.scrumId)?.nombre
                  ?? personasSquad.find((p) => p.id === valores.scrumId)?.nombre
                  ?? scrumAsignado?.nombre
                  ?? valores.scrumId}
              </option>
            )}
            {scrums.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </Selector>
        </label>
      </fieldset>
      <CampoAnalistaRequerimientos
        reqId={req.id}
        valorSeleccionado={valores.analistaId}
        onCambiarSeleccion={(id) => actualizar('analistaId', id)}
        valorPersistido={req.solicitud?.analista_requerimientos_id ?? null}
        squadId={valores.squadId}
        analistas={analistas}
        personas={personas}
        personasSquad={personasSquad}
        analistaAsignado={analistaAsignado}
        puedeEditarReq={puedeEditarReq}
        puedeEditarAnalista={puedeEditarAnalista}
        onGuardado={onGuardadoAnalista}
      />
      <fieldset disabled={!puedeEditarReq} style={{ display: 'contents' }}>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Horas estimadas inicialmente</span>
          <Campo data-analytics-id="requerimiento.horas_iniciales" value={valores.horasIniciales} onChange={(e) => actualizar('horasIniciales', e.target.value)} type="number" step="any"
            className="w-full" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Horas estimadas</span>
          <Campo data-analytics-id="requerimiento.horas" value={valores.horas} onChange={(e) => actualizar('horas', e.target.value)} type="number" step="any"
            className="w-full" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Fecha y hora de solicitud</span>
          <Campo data-analytics-id="requerimiento.fecha_solicitud" value={valores.fechaSolicitudActa} onChange={(e) => actualizar('fechaSolicitudActa', e.target.value)}
            type="datetime-local" className="w-full" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Fecha límite</span>
          <Campo
            value={req.fecha_limite ? req.fecha_limite.slice(0, 16).replace('T', ' ') : '—'}
            readOnly disabled
            className="w-full" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Fecha real entrega de estimaciones</span>
          <Campo data-analytics-id="requerimiento.fecha_real_entrega" value={valores.fechaRealEntregaEst} onChange={(e) => actualizar('fechaRealEntregaEst', e.target.value)}
            type="datetime-local"
            disabled={!puedeEditarReq}
            className="w-full" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Acta de trabajo</span>
          <Campo data-analytics-id="requerimiento.acta_trabajo" value={valores.actaTrabajo} onChange={(e) => actualizar('actaTrabajo', e.target.value)}
            disabled={!puedeEditarReq}
            placeholder="Número o referencia del acta de trabajo"
            className="w-full" />
        </label>
      </fieldset>
      <CampoIdAzureHitss
        reqId={req.id}
        valorInicial={req.id_azure_hitss}
        puedeEditar={puedeEditarIdAzure}
        onGuardado={onGuardadoIdAzure}
      />
      </div>
    </form>
  )
}
