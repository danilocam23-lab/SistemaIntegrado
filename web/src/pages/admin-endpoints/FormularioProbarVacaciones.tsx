// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { Aviso, Boton, Campo } from '../../components/ui'
import type { EstadoAdminEndpoints } from './useAdminEndpoints'

type Props = Pick<
  EstadoAdminEndpoints,
  | 'apiKeyVacacionesIntegracion'
  | 'setApiKeyVacacionesIntegracion'
  | 'idSolicitudVacaciones'
  | 'setIdSolicitudVacaciones'
  | 'generarIdSolicitudVacaciones'
  | 'emailVacaciones'
  | 'setEmailVacaciones'
  | 'fechaInicioVacaciones'
  | 'setFechaInicioVacaciones'
  | 'fechaFinVacaciones'
  | 'setFechaFinVacaciones'
  | 'aprobadorVacaciones'
  | 'setAprobadorVacaciones'
  | 'cuerpoVacaciones'
  | 'cargandoVacacionesIntegracion'
  | 'probarVacacionesIntegracion'
>

/**
 * Prueba de `POST /api/integracion/vacaciones` (API_KEY_VACACIONES). Aquí no hay
 * selector de aplicación: la app sale de la persona identificada por el email.
 */
export function FormularioProbarVacaciones({
  apiKeyVacacionesIntegracion,
  setApiKeyVacacionesIntegracion,
  idSolicitudVacaciones,
  setIdSolicitudVacaciones,
  generarIdSolicitudVacaciones,
  emailVacaciones,
  setEmailVacaciones,
  fechaInicioVacaciones,
  setFechaInicioVacaciones,
  fechaFinVacaciones,
  setFechaFinVacaciones,
  aprobadorVacaciones,
  setAprobadorVacaciones,
  cuerpoVacaciones,
  cargandoVacacionesIntegracion,
  probarVacacionesIntegracion,
}: Props) {
  return (
    <form onSubmit={probarVacacionesIntegracion} className="tarjeta tarjeta-pad">
      <div className="mb-3">
        <h2 className="titulo-seccion">Probar integración de vacaciones</h2>
        <p className="text-xs text-slate-500">
          POST /api/integracion/vacaciones — aplica vacaciones aprobadas a Capacidades. Requiere
          API_KEY_VACACIONES (clave de escritura independiente). La aplicación se deduce de la persona.
        </p>
      </div>
      <Aviso tono="alerta" className="mb-3">
        Este endpoint ESCRIBE de verdad: descuenta horas en Capacidades y agrega una nota. Reenviar el mismo
        id_solicitud no vuelve a descontar (responde duplicada).
      </Aviso>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">X-API-Key vacaciones</span>
          <Campo
            type="password"
            value={apiKeyVacacionesIntegracion}
            onChange={(e) => setApiKeyVacacionesIntegracion(e.target.value)}
            placeholder="Clave configurada en API_KEY_VACACIONES"
            required
            className="min-w-72"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">id_solicitud</span>
          <span className="flex gap-2">
            <Campo
              value={idSolicitudVacaciones}
              onChange={(e) => setIdSolicitudVacaciones(e.target.value)}
              required
              className="min-w-56"
            />
            <Boton type="button" tamano="sm" variante="secundario" onClick={generarIdSolicitudVacaciones}>
              Nuevo
            </Boton>
          </span>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Email de la persona</span>
          <Campo
            type="email"
            value={emailVacaciones}
            onChange={(e) => setEmailVacaciones(e.target.value)}
            placeholder="persona@empresa.com"
            required
            className="min-w-64"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Fecha inicio</span>
          <Campo
            type="date"
            value={fechaInicioVacaciones}
            onChange={(e) => setFechaInicioVacaciones(e.target.value)}
            required
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Fecha fin</span>
          <Campo
            type="date"
            value={fechaFinVacaciones}
            onChange={(e) => setFechaFinVacaciones(e.target.value)}
            required
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Aprobador (opcional)</span>
          <Campo
            value={aprobadorVacaciones}
            onChange={(e) => setAprobadorVacaciones(e.target.value)}
            className="min-w-56"
          />
        </label>
        <Boton variante="primario" type="submit" disabled={cargandoVacacionesIntegracion}>
          {cargandoVacacionesIntegracion ? 'Aplicando...' : 'Aplicar vacaciones'}
        </Boton>
      </div>
      <p className="mt-2 font-mono text-xs text-slate-500">POST /api/integracion/vacaciones</p>
      <pre className="mt-1 overflow-auto rounded-lg bg-slate-50 p-2 font-mono text-xs text-slate-600">
        {JSON.stringify(cuerpoVacaciones, null, 2)}
      </pre>
    </form>
  )
}
