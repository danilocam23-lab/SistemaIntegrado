// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { useLista } from '../../api/hooks'
import { AreaTexto, Aviso, Boton, Campo, Chip, FiltroDesplegable, Selector } from '../../components/ui'
import { TIPIFICACIONES } from '../../constantes'
import type { SeguimientoHitssCategoria } from '../configuracion/tipos'
import type { ValoresRequerimiento } from './useRequerimientoDetalle'
import { CATEGORIA_OTRA, validarSeguimientoHitss } from './validacionSeguimientoHitss'

interface Props {
  seguimiento: string
  tipificacion: string
  categorias: string[]
  categoriaOtra: string
  onCambiar: <K extends keyof ValoresRequerimiento>(clave: K, valor: ValoresRequerimiento[K]) => void
  puedeEditarTipificacion: boolean
  onGuardar: () => void
}

interface LineaSeguimiento {
  clave: number
  fecha: string | null
  fechaOrden: number | null
  texto: string
}

// Convención informal: "DD/MM/AAAA_texto" o "DD/MM/AAAA-texto" por línea. No
// todas las líneas la siguen (texto histórico libre): lo que no matchea se
// muestra tal cual, sin fecha ni reordenar.
const PATRON_FECHA = /^(\d{2})\/(\d{2})\/(\d{4})[_-]\s*(.*)$/

function parsearSeguimiento(seguimiento: string): LineaSeguimiento[] {
  return seguimiento
    .split('\n')
    .filter((linea) => linea.trim() !== '')
    .map((linea, indice) => {
      const coincidencia = linea.match(PATRON_FECHA)
      if (!coincidencia) {
        return { clave: indice, fecha: null, fechaOrden: null, texto: linea }
      }
      const [, dia, mes, anio, texto] = coincidencia
      const fecha = `${dia}/${mes}/${anio}`
      const fechaValida = new Date(Number(anio), Number(mes) - 1, Number(dia))
      const fechaOrden = Number.isNaN(fechaValida.getTime()) ? null : fechaValida.getTime()
      return { clave: indice, fecha, fechaOrden, texto }
    })
}

function ordenarPorFechaDesc(lineas: LineaSeguimiento[]): LineaSeguimiento[] {
  const todasConFecha = lineas.every((l) => l.fechaOrden !== null)
  if (!todasConFecha) return lineas
  return [...lineas].sort((a, b) => (b.fechaOrden as number) - (a.fechaOrden as number))
}

/**
 * Tarjeta "Seguimiento Hitss". `onCambiar` escribe en el MISMO estado `campos`
 * del hook que la tarjeta de datos generales (invariante: "Guardar cambios"
 * arrastra lo tecleado aquí sin haberlo guardado aparte).
 *
 * En modo lectura se muestra como línea de tiempo (parseo de presentación,
 * sin tocar el campo de texto libre guardado); "Editar" alterna al `AreaTexto`.
 */
export default function SeccionSeguimientoHitss({
  seguimiento,
  tipificacion,
  categorias,
  categoriaOtra,
  onCambiar,
  puedeEditarTipificacion,
  onGuardar,
}: Props) {
  const [editando, setEditando] = useState(false)
  const [mostrarErrores, setMostrarErrores] = useState(false)
  const { datos: catalogo, error: errorCatalogo } = useLista<SeguimientoHitssCategoria>('/seguimiento-hitss-categorias')
  const lineas = ordenarPorFechaDesc(parsearSeguimiento(seguimiento))

  // Catálogo + valores guardados que ya no estén en él (siguen visibles) + "Otra" fija al final.
  const nombresCatalogo = catalogo.map((c) => c.categoria)
  const huerfanas = categorias.filter((c) => c !== CATEGORIA_OTRA && !nombresCatalogo.includes(c))
  const opcionesCategoria = [
    ...nombresCatalogo.filter((c) => c !== CATEGORIA_OTRA),
    ...huerfanas,
    CATEGORIA_OTRA,
  ]
  const incluyeOtra = categorias.includes(CATEGORIA_OTRA)
  const requiereCategoria = tipificacion !== ''
  const errores = mostrarErrores
    ? validarSeguimientoHitss(tipificacion, categorias, categoriaOtra)
    : { categorias: '', categoriaOtra: '' }

  // Adaptador Set ↔ string[] para FiltroDesplegable; al quitar "Otra" se limpia "¿Cuál?".
  const setActivosCategoria: Dispatch<SetStateAction<Set<string>>> = (accion) => {
    const nuevo = typeof accion === 'function' ? accion(new Set(categorias)) : accion
    onCambiar('categoriasSeguimiento', opcionesCategoria.filter((o) => nuevo.has(o)))
    if (!nuevo.has(CATEGORIA_OTRA)) onCambiar('categoriaOtra', '')
  }

  function guardar(): void {
    const e = validarSeguimientoHitss(tipificacion, categorias, categoriaOtra)
    if (e.categorias || e.categoriaOtra) {
      setMostrarErrores(true)
      return
    }
    setMostrarErrores(false)
    onGuardar()
    setEditando(false)
  }

  return (
    <div className="tarjeta tarjeta-pad">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="etiqueta-sup">Seguimiento Hitss</h2>
        {puedeEditarTipificacion && !editando && (
          <Boton variante="secundario" tamano="sm" onClick={() => setEditando(true)}>
            Editar
          </Boton>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="text-sm sm:col-span-2 lg:col-span-3">
          <span className="mb-1 block text-slate-600">Seguimiento Hitss</span>
          {editando ? (
            <AreaTexto
              value={seguimiento}
              onChange={(e) => onCambiar('seguimiento', e.target.value)}
              rows={6}
              disabled={!puedeEditarTipificacion}
              className="w-full"
            />
          ) : lineas.length > 0 ? (
            <ul className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              {lineas.map((linea) => (
                <li key={linea.clave} className="flex flex-wrap gap-x-2 gap-y-0.5 text-sm">
                  {linea.fecha && (
                    <span className="shrink-0 font-mono text-xs text-slate-400">{linea.fecha}</span>
                  )}
                  <span className="text-slate-700">{linea.texto}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-400">Sin seguimiento registrado.</p>
          )}
        </div>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Tipificación</span>
          <Selector value={tipificacion} onChange={(e) => onCambiar('tipificacion', e.target.value)}
            disabled={!puedeEditarTipificacion}
            className="w-full">
            <option value="">— Seleccionar —</option>
            {TIPIFICACIONES.map((t) => <option key={t.valor} value={t.valor}>{t.etiqueta}</option>)}
          </Selector>
        </label>
        {requiereCategoria && (
        <div className="text-sm">
          <span className="mb-1 block text-slate-600">
            Categoría
            {requiereCategoria && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
            {requiereCategoria && <span className="sr-only"> (obligatoria)</span>}
          </span>
          {puedeEditarTipificacion && (
            <FiltroDesplegable
              label="Seleccionar categorías"
              opciones={opcionesCategoria}
              activos={new Set(categorias)}
              setActivos={setActivosCategoria}
              anchoPanel="260px"
            />
          )}
          {categorias.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Categorías seleccionadas">
              {categorias.map((c) => <Chip key={c} tono="marca">{c}</Chip>)}
            </div>
          ) : (
            !puedeEditarTipificacion && <p className="text-sm text-slate-400">Sin categorías.</p>
          )}
          {errorCatalogo && (
            <Aviso tono="alerta" className="mt-1.5">No se pudo cargar el catálogo de categorías.</Aviso>
          )}
          {errores.categorias && (
            <p role="alert" className="mt-1 text-xs text-red-600">{errores.categorias}</p>
          )}
        </div>
        )}
        {requiereCategoria && incluyeOtra && (
          <label className="text-sm">
            <span className="mb-1 block text-slate-600">
              ¿Cuál?<span className="ml-0.5 text-red-600" aria-hidden="true">*</span>
            </span>
            <Campo data-analytics-id="requerimiento.categoria_otra" value={categoriaOtra}
              onChange={(e) => onCambiar('categoriaOtra', e.target.value)}
              disabled={!puedeEditarTipificacion} maxLength={200}
              aria-required="true" aria-invalid={errores.categoriaOtra ? true : undefined}
              className="w-full" />
            {errores.categoriaOtra && (
              <span role="alert" className="mt-1 block text-xs text-red-600">{errores.categoriaOtra}</span>
            )}
          </label>
        )}
      </div>
      {mostrarErrores && (errores.categorias || errores.categoriaOtra) && (
        <Aviso tono="error" className="mt-3">Completa los campos obligatorios antes de guardar.</Aviso>
      )}
      {puedeEditarTipificacion && (
        <Boton variante="primario" onClick={guardar} className="mt-3">
          Guardar cambios
        </Boton>
      )}
    </div>
  )
}
