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

export type ModoCarga = 'completo' | 'por_mes'

interface ErrorFila {
  fila: number | string
  mensaje: string
}

interface Resultado {
  insertadas: number
  eliminadas: number
}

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
  const valido = !!analisis && analisis.faltantes.length === 0 && filas.length > 0

  async function enviar() {
    if (!valido) return
    setEnviando(true)
    setError('')
    setErroresFila([])
    try {
      const r = await client.post<Resultado>('/wo-facturadas/carga', {
        archivo,
        hoja,
        modo,
        filas,
      })
      setResultado({ insertadas: r.data.insertadas, eliminadas: r.data.eliminadas })
      setConfirmando(false)
      onCargado()
    } catch (err) {
      setConfirmando(false)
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
        setError('El archivo tiene errores y no se cargó ningún registro.')
        setErroresFila(errores)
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
            ? 'Modo Completo: se borra toda la información de la aplicación activa y se vuelve a cargar.'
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
          <Aviso tono={filas.length > 0 ? 'exito' : 'alerta'}>
            {filas.length > 0
              ? `Se cargarán ${filas.length} filas de la hoja "${hoja}".`
              : 'La hoja no tiene filas con datos.'}
          </Aviso>
        )}

        {confirmando && (
          <Aviso tono="alerta">
            Se borrarán todos los registros de la aplicación y se cargarán {filas.length} filas.
          </Aviso>
        )}

        {error && (
          <Aviso tono="error">
            <p>{error}</p>
            {erroresFila.length > 0 && (
              <ul className="mt-2 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5">
                {erroresFila.map((e, i) => (
                  <li key={i}>
                    {Number(e.fila) === 0 ? e.mensaje : `Fila ${e.fila}: ${e.mensaje}`}
                  </li>
                ))}
              </ul>
            )}
          </Aviso>
        )}

        {resultado && (
          <Aviso tono="exito">
            Carga completada: {resultado.insertadas} registros insertados y {resultado.eliminadas}{' '}
            eliminados.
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
              {enviando ? 'Cargando…' : confirmando ? 'Confirmar y cargar' : 'Cargar'}
            </Boton>
          )}
        </div>
      </div>
    </Modal>
  )
}
