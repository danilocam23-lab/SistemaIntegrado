// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { useState } from 'react'
import type { WorkBook } from 'xlsx'
import client from '../../api/client'
import { mensajeError } from '../../api/hooks'
import Modal from '../../components/Modal'
import { Aviso, Boton } from '../../components/ui'
import { analizarHoja, leerLibro } from './leerExcel'
import type { ResultadoHoja } from './leerExcel'
import HomologacionAplicaciones from './HomologacionAplicaciones'
import { extraerSinHomologar, useHomologacionAplicaciones } from './useHomologacionAplicaciones'

export type ModoCarga = 'completo' | 'por_mes'

interface ErrorFila {
  fila: number | string
  mensaje: string
}

interface Resultado {
  insertadas: number
  eliminadas: number
  omitidas_sin_oc?: number
}

const MAX_ERRORES_VISIBLES = 200

interface Props {
  abierto: boolean
  modo: ModoCarga
  onCerrar: () => void
  onCargado: () => void
}

export default function CargaWOFacturadasModal({ abierto, modo, onCerrar, onCargado }: Props) {
  const [archivo, setArchivo] = useState('')
  const [libro, setLibro] = useState<WorkBook | null>(null)
  const [hojas, setHojas] = useState<string[]>([])
  const [hoja, setHoja] = useState('')
  const [analisis, setAnalisis] = useState<ResultadoHoja | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const [erroresFila, setErroresFila] = useState<ErrorFila[]>([])
  const [resultado, setResultado] = useState<Resultado | null>(null)

  function reiniciar() {
    setArchivo('')
    setLibro(null)
    setHojas([])
    setHoja('')
    setAnalisis(null)
    setConfirmando(false)
    setError('')
    setErroresFila([])
    setResultado(null)
  }

  function cerrar() {
    reiniciar()
    onCerrar()
  }

  function elegirHoja(l: WorkBook, nombre: string) {
    setHoja(nombre)
    setAnalisis(analizarHoja(l, nombre))
    setConfirmando(false)
    setError('')
    setErroresFila([])
    setResultado(null)
  }

  async function alElegirArchivo(f: File | undefined) {
    reiniciar()
    if (!f) return
    setArchivo(f.name)
    try {
      const l = await leerLibro(f)
      setLibro(l)
      setHojas(l.SheetNames)
      if (l.SheetNames.length > 0) elegirHoja(l, l.SheetNames[0])
    } catch {
      setError('No fue posible leer el archivo. Verifica que sea un Excel válido.')
    }
  }

  const filas = analisis?.filas ?? []
  const estructuraValida = !!analisis && analisis.faltantes.length === 0 && filas.length > 0
  const homologacion = useHomologacionAplicaciones(estructuraValida ? filas : [])
  const valido = estructuraValida && !homologacion.bloqueada

  async function enviar() {
    if (!valido || enviando) return
    setEnviando(true)
    setError('')
    setErroresFila([])
    try {
      await homologacion.guardar()
      const r = await client.post<Resultado>('/wo-facturadas/carga', {
        archivo,
        hoja,
        modo,
        filas,
      })
      setResultado(r.data)
      setConfirmando(false)
      onCargado()
    } catch (err) {
      setConfirmando(false)
      const sinHomologar = extraerSinHomologar(err)
      if (sinHomologar && sinHomologar.length > 0) {
        homologacion.marcarNuevos(sinHomologar)
        setError('Hay aplicaciones sin homologar. Asigna un squad a cada una para continuar.')
        return
      }
      const data = (err as {
        response?: { data?: { errores?: ErrorFila[]; detail?: { errores?: ErrorFila[] } | unknown } }
      })?.response?.data
      const det = data?.detail as { errores?: ErrorFila[] } | undefined
      const errores = Array.isArray(data?.errores)
        ? data.errores
        : det && !Array.isArray(det) && Array.isArray(det.errores)
          ? det.errores
          : null
      if (errores) {
        // El backend numera por índice + 2 sobre lo enviado: se traduce al número real del Excel.
        const numeros = analisis?.numerosFila ?? []
        setError('El archivo tiene errores y no se cargó ningún registro.')
        setErroresFila(
          errores.map((e) => {
            const n = Number(e.fila)
            return n >= 2 && numeros[n - 2] !== undefined ? { ...e, fila: numeros[n - 2] } : e
          }),
        )
      } else {
        setError(mensajeError(err))
      }
    } finally {
      setEnviando(false)
    }
  }

  function alCargar() {
    if (modo === 'completo' && !confirmando) setConfirmando(true)
    else void enviar()
  }

  return (
    <Modal titulo="Cargar WO facturadas desde Excel" abierto={abierto} onCerrar={cerrar} ancho="xl">
      <div className="space-y-4">
        <Aviso tono={modo === 'completo' ? 'alerta' : 'info'}>
          {modo === 'completo'
            ? 'Modo Completo: se borran todos los registros de WO facturadas y se vuelve a cargar.'
            : 'Modo Por mes: solo se añaden los datos del archivo.'}
        </Aviso>

        <label className="block text-sm text-slate-700">
          <span className="mb-1 block font-medium">Archivo (.xlsx, .xls)</span>
          <input
            type="file"
            accept=".xlsx,.xls"
            disabled={enviando}
            onChange={(e) => void alElegirArchivo(e.target.files?.[0])}
          />
        </label>

        {hojas.length > 0 && libro && (
          <fieldset className="space-y-1 text-sm text-slate-700">
            <legend className="mb-1 font-medium">Hoja a cargar</legend>
            {hojas.map((nombre) => (
              <label key={nombre} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="hoja-wo-facturadas"
                  checked={hoja === nombre}
                  disabled={enviando}
                  onChange={() => elegirHoja(libro, nombre)}
                />
                <span>{nombre}</span>
              </label>
            ))}
          </fieldset>
        )}

        {analisis && analisis.faltantes.length > 0 && (
          <Aviso tono="error">
            <p className="font-medium">El archivo no tiene la estructura esperada</p>
            <p>Columnas faltantes: {analisis.faltantes.join(', ')}</p>
          </Aviso>
        )}
        {analisis && analisis.faltantes.length === 0 && (
          <>
            <Aviso tono="info">
              Filas leídas: {analisis.leidas} · Sin OC SUIN (se omiten): {analisis.sinOc} · Se
              cargarán: {filas.length}
            </Aviso>
            {filas.length === 0 && <Aviso tono="alerta">Ninguna fila tiene OC SUIN.</Aviso>}
          </>
        )}

        {estructuraValida && (
          <HomologacionAplicaciones homologacion={homologacion} deshabilitado={enviando} />
        )}

        {confirmando && (
          <Aviso tono="alerta">
            Se borrarán todos los registros de WO facturadas y se cargarán {filas.length} filas.
          </Aviso>
        )}

        {error && (
          <Aviso tono="error">
            <p>{error}</p>
            {erroresFila.length > 0 && (
              <>
                <p className="mt-2 font-medium">Total de errores: {erroresFila.length}</p>
                <ul className="mt-1 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5">
                  {erroresFila.slice(0, MAX_ERRORES_VISIBLES).map((e, i) => (
                    <li key={i}>
                      {Number(e.fila) === 0 ? e.mensaje : `Fila ${e.fila}: ${e.mensaje}`}
                    </li>
                  ))}
                  {erroresFila.length > MAX_ERRORES_VISIBLES && (
                    <li className="list-none">
                      … y {erroresFila.length - MAX_ERRORES_VISIBLES} más
                    </li>
                  )}
                </ul>
              </>
            )}
          </Aviso>
        )}

        {resultado && (
          <Aviso tono="exito">
            Insertadas: {resultado.insertadas} · Eliminadas: {resultado.eliminadas} · Omitidas sin
            OC SUIN: {resultado.omitidas_sin_oc ?? analisis?.sinOc ?? 0}
          </Aviso>
        )}

        <div className="flex justify-end gap-2">
          <Boton onClick={cerrar} disabled={enviando}>
            {resultado ? 'Cerrar' : 'Cancelar'}
          </Boton>
          {!resultado && confirmando && (
            <Boton onClick={() => setConfirmando(false)} disabled={enviando}>
              Volver
            </Boton>
          )}
          {!resultado && (
            <Boton
              variante={confirmando ? 'peligro' : 'primario'}
              onClick={alCargar}
              disabled={!valido || enviando}
            >
              {enviando ? `Cargando ${filas.length} filas…` : confirmando ? 'Confirmar y cargar' : 'Cargar'}
            </Boton>
          )}
        </div>
      </div>
    </Modal>
  )
}
