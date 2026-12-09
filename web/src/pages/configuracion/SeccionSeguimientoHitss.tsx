// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import Modal from '../../components/Modal'
import { AreaTexto, Aviso, Boton, Campo, TablaScroll } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import type { SeguimientoHitssState } from './useSeguimientoHitss'

type Props = SeguimientoHitssState

export function SeccionSeguimientoHitss({
  filas,
  cargando,
  error,
  recargar,
  modoConsolidado,
  aviso,
  modalAbierto,
  editando,
  categoria,
  setCategoria,
  ejemploReal,
  setEjemploReal,
  guardando,
  avisoModal,
  abrirCrear,
  abrirEditar,
  cerrarModal,
  guardar,
  eliminar,
}: Props) {
  const { tienePermiso } = useAuth()
  const puedeEditar = tienePermiso('admin.configuracion.editar') && !modoConsolidado

  return (
    <div>
      <p className="mb-4 text-sm text-slate-500">
        Categorías de seguimiento Hitss con un ejemplo real de cada una.
      </p>

      {modoConsolidado && (
        <Aviso tono="info" className="mb-3">
          Estás en modo consolidado: selecciona una aplicación para crear, editar o eliminar categorías.
        </Aviso>
      )}
      {error && (
        <Aviso tono="error" className="mb-3">
          {error}
          <Boton tamano="sm" onClick={recargar} disabled={cargando}>Reintentar</Boton>
        </Aviso>
      )}
      {aviso && <Aviso tono="error" className="mb-3">{aviso}</Aviso>}

      {puedeEditar && (
        <div className="mb-4">
          <Boton variante="primario" onClick={abrirCrear}>Nueva categoría</Boton>
        </div>
      )}

      <TablaScroll>
        <table className="tabla">
          <thead>
            <tr>
              <th>Categoría</th>
              <th>Ejemplo real</th>
              {puedeEditar && <th></th>}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.id}>
                <td className="font-medium">{f.categoria}</td>
                <td className="whitespace-pre-wrap break-words">{f.ejemplo_real}</td>
                {puedeEditar && (
                  <td className="whitespace-nowrap text-center">
                    <button type="button" onClick={() => abrirEditar(f)} className="enlace-accion mr-3">Editar</button>
                    <button type="button" onClick={() => void eliminar(f)} className="enlace-accion enlace-accion-peligro">Eliminar</button>
                  </td>
                )}
              </tr>
            ))}
            {cargando && filas.length === 0 && (
              <tr><td colSpan={3} className="text-center text-slate-400">Cargando…</td></tr>
            )}
            {!cargando && filas.length === 0 && !error && (
              <tr><td colSpan={3} className="text-center text-slate-400">Sin categorías de seguimiento.</td></tr>
            )}
          </tbody>
        </table>
      </TablaScroll>

      {modalAbierto && (
        <Modal titulo={editando ? 'Editar categoría' : 'Nueva categoría'} abierto onCerrar={cerrarModal}>
          <form
            data-analytics-form={editando ? undefined : 'seguimiento_hitss_categoria'}
            onSubmit={(e) => void guardar(e)}
            className="space-y-3"
          >
            {avisoModal && <Aviso tono="error">{avisoModal}</Aviso>}
            <Campo
              etiqueta="Categoría"
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              required
              autoFocus
              className="w-full"
            />
            <AreaTexto
              etiqueta="Ejemplo real"
              value={ejemploReal}
              onChange={(e) => setEjemploReal(e.target.value)}
              rows={6}
              className="w-full"
            />
            <div className="flex justify-end gap-2 pt-1">
              <Boton type="button" variante="secundario" onClick={cerrarModal}>Cancelar</Boton>
              <Boton type="submit" variante="primario" disabled={guardando}>Guardar</Boton>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
