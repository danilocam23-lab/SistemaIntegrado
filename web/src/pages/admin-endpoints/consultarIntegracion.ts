// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

/** `detail` puede ser texto o una lista de errores de validación (422 de FastAPI). */
function textoDetalle(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail
      .map((d) => {
        if (d && typeof d === 'object' && 'msg' in d) {
          const loc = Array.isArray((d as { loc?: unknown[] }).loc)
            ? (d as { loc: unknown[] }).loc.filter((x) => x !== 'body').join('.')
            : ''
          return `${loc ? `${loc}: ` : ''}${String((d as { msg: unknown }).msg)}`
        }
        return typeof d === 'string' ? d : JSON.stringify(d)
      })
      .join('; ')
  }
  return JSON.stringify(detail)
}

/** Llama a un endpoint de `/api/integracion/*` autenticado con `X-API-Key` (sin pasar por el cliente axios). */
export async function consultarIntegracion(
  ruta: string,
  apiKey: string,
  params?: Record<string, string>,
  nombreClave = "API Key",
  opciones: { metodo?: 'GET' | 'POST'; cuerpo?: unknown } = {},
): Promise<unknown> {
  const query = new URLSearchParams(params ?? {})
  const queryString = query.toString()
  const url = `${import.meta.env.BASE_URL}api${ruta}${queryString ? `?${queryString}` : ''}`
  const metodo = opciones.metodo ?? 'GET'
  const tieneCuerpo = opciones.cuerpo !== undefined
  const resp = await fetch(url, {
    method: metodo,
    headers: {
      'X-API-Key': apiKey,
      ...(tieneCuerpo ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(tieneCuerpo ? { body: JSON.stringify(opciones.cuerpo) } : {}),
  })
  const texto = await resp.text()
  let data: unknown = texto
  if (texto) {
    try {
      data = JSON.parse(texto)
    } catch {
      data = texto
    }
  }
  if (!resp.ok) {
    const detalle = data && typeof data === 'object' && 'detail' in data
      ? textoDetalle((data as { detail: unknown }).detail)
      : `HTTP ${resp.status}`
    const ayuda = resp.status === 401 ? ` Verifica que estés usando ${nombreClave}.` : ''
    throw new Error(`${detalle}.${ayuda}`)
  }
  return data
}
