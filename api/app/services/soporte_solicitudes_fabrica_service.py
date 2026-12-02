# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Lógica de negocio de Soporte / Solicitudes Fábrica."""
from __future__ import annotations

import asyncio
import csv
import io
import logging
import re
import time
import unicodedata
from datetime import UTC, date, datetime
from pathlib import Path
from urllib.parse import parse_qsl, quote, unquote, urlencode, urlparse, urlunparse

import httpx
import openpyxl
from beanie.operators import In

from app.documents.aplicacion import Aplicacion
from app.documents.configuracion import Configuracion
from app.documents.persona import Persona
from app.documents.soporte_solicitud_fabrica import (
    ErrorValidacionSoporte,
    SoporteSolicitudFabrica,
    SoporteSolicitudFabricaSyncLog,
)
from app.documents.squad import Squad
from app.errors import NoEncontrado
from app.middleware.aplicacion import ContextoAplicacion
from app.repositories.soporte_solicitudes_fabrica_repository import (
    SoporteSolicitudesFabricaRepository,
)

logger = logging.getLogger(__name__)

# Clave de configuración (Configuración > Carga de Excel) con la ruta local de
# la carpeta donde el proceso automático busca el Excel de Solicitudes Fábrica.
CLAVE_RUTA_CARGA_LOCAL = "soporte.solicitudes_fabrica.ruta_carga_local"

# Etiquetas del dashboard de soporte para valores vacíos.
SIN_DATO = "(Sin dato)"
SIN_TASK = "(Sin task)"


DEFAULT_FUENTE_URL = (
    "https://globalhitss-my.sharepoint.com/:f:/r/personal/storage01_col_hitss_com/Documents/"
    "GERENCIA%20DE%20SOPORTE%20Y%20MONITOREO/12%20-%20FABRICA/DemandaSoporte/"
    "Sabana%20de%20seguimiento?csf=1&web=1&e=DB9ijh"
)
DEFAULT_ARCHIVO_NOMBRE = "Solicitudes Fabrica soporte"
DEFAULT_ARCHIVO_CANDIDATOS = (
    "Solicitudes Fabrica soporte.xlsx",
    "Solicitudes Fabrica soporte.xlsm",
)
COLUMNAS_OBJETIVO = [
    "Work Order ID",
    "Applicant",
    "Summary",
    "Detailed Description",
    "CI",
    "ASGRP",
    "Lider",
    "Squad",
    "Assigned To",
    "Status WO",
    "Priority",
    "Task ID 10",
    "Task Name 10",
    "Status Task 10",
    "Assignee Group 10",
    "Assignee 10",
    "Start Assignment Task 10",
    "End Assignment Task 10",
    "Total Hours Assigned Task 10",
    "Total Minutes Assigned Task 10",
    "Task ID 20",
    "Task Name 20",
    "Status Task 20",
    "Assignee Group 20",
    "Assignee 20",
    "Start Assignment Task 20",
    "End Assignment Task 20",
    "Total Hours Assigned Task 20",
    "Total Minutes Assigned Task 20",
    "Task ID 30",
    "Task Name 30",
    "Status Task 30",
    "Assignee Group 30",
    "Assignee 30",
    "Start Assignment Task 30",
    "End Assignment Task 30",
    "Total Hours Assigned Task 30",
    "Total Minutes Assigned Task 30",
    "Fecha_Requerida_Entrega",
    "Fecha_Requerida_Inicio",
    "Fecha_Inicio_Real",
    "Fecha_Programada_Inicio",
    "Fecha_Programada_Fin",
    "Fecha_Fin_Real",
    "Horas_Estimadas",
    "Minutos_Estimados",
    "Horas_Aprobadas",
    "Minutos_Aprobados",
    "Horas_Reales",
    "Minutos_Reales",
    "Tipo_Requerimiento_Padre",
    "Etapa de Desarrollo",
    "Fecha de Entrega a Pruebas",
    "Fecha_Asignacion_Contratista",
    "ANS_Oportunidad",
    "Estado_ANS_Oportunidad",
    "ANS_Cumplimiento",
    "Estado_ANS_Cumplimiento",
    "ANS_inicio_trabajo",
    "Estado_ANS_inicio_trabajo",
]


def _norm_txt(valor: str | None) -> str:
    raw = (valor or "").strip().lower()
    raw = unicodedata.normalize("NFKD", raw)
    raw = "".join(c for c in raw if not unicodedata.combining(c))
    return " ".join(raw.split())


def _header_key(valor: str) -> str:
    t = _norm_txt(valor)
    return "".join(c for c in t if c.isalnum())

def _headers_sin_fijos(headers: list[str]) -> list[str]:
    excluidos = {"lthitss", "lider", "squad", "liderysquad", "lidersquad"}
    salida: list[str] = []
    vistos: set[str] = set()
    for h in headers:
        if not h:
            continue
        k = _header_key(h)
        if k in excluidos or h in vistos:
            continue
        vistos.add(h)
        salida.append(h)
    return salida


def _normalizar_path_sharepoint(path: str) -> str:
    """
    Convierte rutas de compartición de SharePoint (/:f:/r/..., /:x:/r/...) a ruta real (/personal/...).
    """
    p = path or ""
    m = re.match(r"^/:.\:/r(/.+)$", p, flags=re.IGNORECASE)
    if m:
        return m.group(1)
    return p


def _to_text(v: object) -> str:
    if v is None:
        return ""
    if isinstance(v, datetime):
        return v.isoformat()
    return str(v).strip()


# Estados de WO que ya no se consideran abiertas (comparación sin mayúsculas).
ESTADOS_WO_CERRADOS = ("cerrado", "cancelado", "terminado")
REGEX_ESTADO_WO_CERRADO = re.compile(
    r"^\s*(" + "|".join(ESTADOS_WO_CERRADOS) + r")\s*$", re.IGNORECASE
)


def _sin_tildes_minusculas(valor: str) -> str:
    base = unicodedata.normalize("NFD", valor)
    return "".join(c for c in base if not unicodedata.combining(c)).strip().lower()


def estado_wo_cerrado(status: object) -> bool:
    """¿El ``Status WO`` es cerrado/cancelado/terminado? Insensible a mayúsculas,
    tildes y espacios sobrantes."""
    return _sin_tildes_minusculas(str(status or "")) in ESTADOS_WO_CERRADOS


def parsear_fecha_wo(valor: object) -> date | None:
    """Convierte la fecha de una WO a ``date``; ``None`` si falta o no se reconoce.

    Acepta ISO (``2026-10-25``, con hora tras ``T`` o espacio), ``dd/mm/yyyy``
    (o con ``-``) con hora opcional y ``yyyy/mm/dd``."""
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    texto = str(valor or "").strip()
    if not texto:
        return None
    solo_fecha = re.split(r"[T\s]", texto, maxsplit=1)[0]
    m = re.fullmatch(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", solo_fecha)
    if m:
        anio, mes, dia = int(m.group(1)), int(m.group(2)), int(m.group(3))
    else:
        m = re.fullmatch(r"(\d{1,2})[-/](\d{1,2})[-/](\d{4})", solo_fecha)
        if not m:
            return None
        dia, mes, anio = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        return date(anio, mes, dia)
    except ValueError:
        return None


def clasificar_wo_proxima_vencer(datos: dict, hoy: date, dias: int) -> tuple[str, int] | None:
    """``(fecha_iso, dias_restantes)`` si la WO está abierta y vence en ``<= dias`` días
    de calendario (negativo = vencida); ``None`` si no aplica."""
    if estado_wo_cerrado(datos.get("Status WO")):
        return None
    fecha = parsear_fecha_wo(datos.get("Fecha_Programada_Fin"))
    if fecha is None:
        return None
    restantes = (fecha - hoy).days
    if restantes > dias:
        return None
    return fecha.isoformat(), restantes


def _extraer_lider_squad(row_por_key: dict[str, str]) -> tuple[str | None, str | None]:
    # 1) columnas separadas
    lider = (row_por_key.get("lider") or row_por_key.get("lthitss") or "").strip()
    squad = (row_por_key.get("squad") or "").strip()
    if lider or squad:
        return (lider or None, squad or None)

    # 2) columna combinada "Líder y Squad"
    valor = (row_por_key.get("liderysquad") or row_por_key.get("lidersquad") or "").strip()
    if not valor:
        return (None, None)

    partes = re.split(r"\s+-\s+|\s+\|\s+|\s+/\s+|;", valor, maxsplit=1)
    if len(partes) == 2:
        return (partes[0].strip() or None, partes[1].strip() or None)
    return (None, None)


# ── Caché en memoria para listar() y resumen() ─────────────────────
_CACHE_TTL = 300  # 5 minutos
_cache_listar: dict[str, tuple[float, dict]] = {}
_cache_resumen: dict[str, tuple[float, dict]] = {}

# Campos ligeros que expone resumen() — se proyectan en Mongo para evitar
# traer y validar los ~65 campos de texto de cada fila.
_RESUMEN_PROJECTION = {
    "_id": 1,
    "lider": 1,
    "squad": 1,
    "datos.Work Order ID": 1,
    "datos.Fecha_Fin_Real": 1,
    "datos.Horas_Estimadas": 1,
    "datos.Horas_Aprobadas": 1,
    "datos.Minutos_Aprobados": 1,
    "datos.Horas_Reales": 1,
    "datos.Status WO": 1,
    "datos.Assigned To": 1,
    "datos.Estado_ANS_Oportunidad": 1,
    "datos.Estado_ANS_Cumplimiento": 1,
    "datos.Estado_ANS_inicio_trabajo": 1,
}

ANS_DETALLE_CAMPOS = {
    "oportunidad": {
        "levantado": "Se_levanto_ANS_Oportunidad",
        "observaciones": "Observaciones_ANS_Oportunidad",
    },
    "cumplimiento": {
        "levantado": "Se_levanto_ANS_Cumplimiento",
        "observaciones": "Observaciones_ANS_Cumplimiento",
    },
    "inicio": {
        "levantado": "Se_levanto_ANS_inicio_trabajo",
        "observaciones": "Observaciones_ANS_inicio_trabajo",
    },
}


def _cache_key(codigos: list[str]) -> str:
    return ",".join(sorted(codigos))


def _cache_invalidar() -> None:
    """Limpia toda la caché (llamar tras sincronizar o editar)."""
    _cache_listar.clear()
    _cache_resumen.clear()


class SoporteSolicitudesFabricaService:
    """Sincroniza y sirve las Solicitudes de Fábrica cargadas desde el Excel de
    OneDrive/SharePoint (una fila por WO), con caché de lectura y bitácora de
    cada sincronización (``SoporteSolicitudFabricaSyncLog``)."""

    @staticmethod
    async def _url_fuente() -> str:
        cfg = await Configuracion.find_one(Configuracion.clave == "soporte.solicitudes_fabrica.onedrive_url")
        return (cfg.valor or "").strip() if cfg and cfg.valor else DEFAULT_FUENTE_URL

    @staticmethod
    async def _token_fuente() -> str | None:
        cfg = await Configuracion.find_one(
            Configuracion.clave == "soporte.solicitudes_fabrica.onedrive_bearer_token"
        )
        token = (cfg.valor or "").strip() if cfg and cfg.valor else ""
        return token or None

    @staticmethod
    def _build_download_candidates(url: str) -> list[str]:
        base = (url or "").strip()
        if not base:
            return []

        parsed = urlparse(base)
        if not parsed.scheme or not parsed.netloc:
            return [base]

        candidatos: list[str] = []

        def add_candidate(path: str, params: list[tuple[str, str]] | None = None) -> None:
            q = params if params is not None else list(parse_qsl(parsed.query, keep_blank_values=True))
            qs = urlencode(q, doseq=True)
            candidatos.append(
                urlunparse((parsed.scheme, parsed.netloc, path, parsed.params, qs, parsed.fragment))
            )

        original_q = list(parse_qsl(parsed.query, keep_blank_values=True))
        share_path = _normalizar_path_sharepoint(parsed.path)
        add_candidate(parsed.path, original_q)
        if share_path != parsed.path:
            add_candidate(share_path, original_q)

        q_download = [(k, v) for k, v in original_q if k.lower() not in {"web", "download", "csf"}]
        q_download.append(("download", "1"))
        add_candidate(parsed.path, q_download)
        if share_path != parsed.path:
            add_candidate(share_path, q_download)

        path_lower = share_path.lower()
        has_excel_name = any(path_lower.endswith(ext) for ext in (".xlsx", ".xlsm", ".xls"))
        if ("/:f:/" in path_lower or not has_excel_name) and not path_lower.endswith("/"):
            folder_path = share_path
        elif share_path.endswith("/"):
            folder_path = share_path[:-1]
        else:
            folder_path = share_path.rsplit("/", 1)[0]

        for nombre in DEFAULT_ARCHIVO_CANDIDATOS:
            nombre_enc = quote(nombre)
            if folder_path.endswith("/"):
                file_path = f"{folder_path}{nombre_enc}"
            else:
                file_path = f"{folder_path}/{nombre_enc}"
            add_candidate(file_path, q_download)
            source_url = f"{parsed.scheme}://{parsed.netloc}{unquote(file_path)}"
            add_candidate("/_layouts/15/download.aspx", [("SourceUrl", source_url)])

        # Elimina duplicados preservando orden
        vistos: set[str] = set()
        unicos: list[str] = []
        for c in candidatos:
            if c in vistos:
                continue
            vistos.add(c)
            unicos.append(c)
        return unicos

    @staticmethod
    async def _descargar_excel(url: str, bearer_token: str | None = None) -> bytes:
        headers = {"User-Agent": "SistemaIntegrado/soporte-sync"}
        if bearer_token:
            headers["Authorization"] = f"Bearer {bearer_token}"

        candidatos = SoporteSolicitudesFabricaService._build_download_candidates(url)
        if not candidatos:
            raise ValueError("No hay URL configurada para descargar el archivo de OneDrive.")

        ultimo_error: str | None = None
        for candidata in candidatos:
            try:
                async with httpx.AsyncClient(timeout=90.0, follow_redirects=True) as cli:
                    resp = await cli.get(candidata, headers=headers)
                    resp.raise_for_status()
                    contenido = resp.content
                    if not contenido:
                        ultimo_error = f"Archivo vacío en {candidata}"
                        continue
                    # XLSX/XLSM es ZIP (PK)
                    if contenido.startswith(b"PK"):
                        return contenido
                    # Algunas respuestas 200 retornan HTML (página de SharePoint) en lugar del archivo.
                    content_type = (resp.headers.get("content-type") or "").lower()
                    if "html" in content_type:
                        ultimo_error = f"La URL retornó HTML en vez de Excel: {candidata}"
                        continue
                    return contenido
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code == 403:
                    ultimo_error = (
                        "Acceso denegado (403). La URL de OneDrive/SharePoint requiere un enlace de descarga "
                        "directa con permisos para el backend o un token Bearer válido en la configuración "
                        "'soporte.solicitudes_fabrica.onedrive_bearer_token'."
                    )
                else:
                    ultimo_error = f"HTTP {exc.response.status_code} en {candidata}"
            except httpx.HTTPError as exc:
                ultimo_error = str(exc)

        raise ValueError(f"No se pudo descargar el archivo desde OneDrive: {ultimo_error or 'sin detalle'}")

    @staticmethod
    async def _parsear_y_validar(contenido: bytes, codigos: list[str]) -> dict:
        # ADR-0008 P4: openpyxl es síncrono; se corre en un hilo para no bloquear
        # el event loop mientras se parsea el archivo descargado de OneDrive.
        wb = await asyncio.to_thread(openpyxl.load_workbook, io.BytesIO(contenido), data_only=True)
        if not wb.worksheets:
            raise ValueError("El archivo Excel no contiene hojas.")
        ws = wb.worksheets[0]

        source_headers_raw = [str(c.value).strip() if c.value is not None else "" for c in ws[1]]
        source_headers = [h for h in source_headers_raw if h]
        if not source_headers:
            raise ValueError("La primera hoja no tiene encabezados.")

        idx_to_key: dict[int, str] = {}
        for i, h in enumerate(source_headers_raw):
            if h:
                idx_to_key[i] = _header_key(h)
        source_header_keys = set(idx_to_key.values())

        if not ({"lider", "squad"} <= source_header_keys) and not ({"lthitss", "squad"} <= source_header_keys) and not (
            {"liderysquad"} <= source_header_keys or {"lidersquad"} <= source_header_keys
        ):
            raise ValueError("No se encontró columna 'LT HITSS' + 'Squad' ni 'Líder y Squad' en la hoja.")

        squads = await Squad.find({"aplicacion_id": {"$in": codigos}}).to_list()

        # Los líderes técnicos pueden estar registrados en cualquier aplicación del sistema,
        # no solo en las del contexto actual. Se busca en todas las aplicaciones para evitar
        # falsos negativos cuando el mismo LT trabaja en múltiples squads/apps.
        todas_personas = await Persona.find({}).to_list()

        squad_por_nombre = {_norm_txt(s.nombre): s for s in squads if s.nombre}

        # Comparación flexible: acepta "LT_HITSS", "LT HITSS", "lt hitss", etc.
        lideres = [p for p in todas_personas if _header_key(p.rol_operativo) == "lthitss"]
        lideres_por_nombre = {_norm_txt(p.nombre): p for p in lideres if p.nombre}

        validos: list[dict] = []
        errores: list[ErrorValidacionSoporte] = []

        for excel_row, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
            if row is None:
                continue
            row_por_key: dict[str, str] = {}
            vacia = True
            for idx, val in enumerate(row):
                key = idx_to_key.get(idx)
                if not key:
                    continue
                txt = _to_text(val)
                row_por_key[key] = txt
                if txt:
                    vacia = False
            if vacia:
                continue

            data = {col: (row_por_key.get(_header_key(col), "") or "") for col in COLUMNAS_OBJETIVO}

            lider, squad = _extraer_lider_squad(row_por_key)
            if not lider:
                errores.append(
                    ErrorValidacionSoporte(
                        fila=excel_row,
                        lider=None,
                        squad=squad,
                        motivo="No se pudo identificar el líder en la fila.",
                    )
                )
                continue
            if not squad:
                errores.append(
                    ErrorValidacionSoporte(
                        fila=excel_row,
                        lider=lider,
                        squad=None,
                        motivo="No se pudo identificar el squad en la fila.",
                    )
                )
                continue

            lider_doc = lideres_por_nombre.get(_norm_txt(lider))
            if lider_doc is None:
                errores.append(
                    ErrorValidacionSoporte(
                        fila=excel_row,
                        lider=lider,
                        squad=squad,
                        motivo="No existe en LT_HITSS.",
                    )
                )
                continue

            squad_doc = squad_por_nombre.get(_norm_txt(squad))
            if squad_doc is None:
                errores.append(
                    ErrorValidacionSoporte(
                        fila=excel_row,
                        lider=lider,
                        squad=squad,
                        motivo="No existe en catálogo de Squad.",
                    )
                )
                continue

            squads_persona_norm = {_norm_txt(s) for s in (lider_doc.squads or [])}
            if _norm_txt(squad_doc.nombre) not in squads_persona_norm and str(squad_doc.id) not in (lider_doc.squads or []):
                errores.append(
                    ErrorValidacionSoporte(
                        fila=excel_row,
                        lider=lider,
                        squad=squad,
                        motivo="No existe la relación LT_HITSS - Squad.",
                    )
                )
                continue

            validos.append(
                {
                    "aplicacion_id": squad_doc.aplicacion_id,
                    "fila_origen": excel_row,
                    "lider": lider,
                    "squad": squad_doc.nombre,
                    "datos": data,
                }
            )

        return {
            "headers": COLUMNAS_OBJETIVO,
            "validos": validos,
            "errores": errores,
            "total_encontrados": len(validos) + len(errores),
        }

    @staticmethod
    async def listar(ctx: ContextoAplicacion) -> dict:
        """Registros visibles para ``ctx`` con sus columnas dinámicas, cacheados
        un tiempo corto (``_CACHE_TTL``) por combinación de aplicaciones."""
        key = _cache_key(ctx.codigos)
        ahora = time.monotonic()
        cached = _cache_listar.get(key)
        if cached and (ahora - cached[0]) < _CACHE_TTL:
            return cached[1]

        registros = await SoporteSolicitudesFabricaRepository.listar(ctx.codigos)
        registros_payload = []
        for r in registros:
            registros_payload.append(
                {
                    "id": str(r.id),
                    "aplicacion_id": r.aplicacion_id,
                    "fila_origen": r.fila_origen,
                    "lider": r.lider,
                    "squad": r.squad,
                    "datos": r.datos,
                    "sincronizado_en": r.sincronizado_en,
                }
            )

        log = await SoporteSolicitudFabricaSyncLog.find(
            {"$or": [{"aplicacion_id": {"$in": ctx.codigos}}, {"aplicacion_id": "__todas__"}]}
        ).sort("-iniciado_en").first_or_none()

        headers: list[str] = []
        vistos: set[str] = set()

        headers_log = _headers_sin_fijos(list(log.headers_excel or COLUMNAS_OBJETIVO)) if log else _headers_sin_fijos(COLUMNAS_OBJETIVO)
        for h in headers_log:
            if h in vistos:
                continue
            vistos.add(h)
            headers.append(h)

        for r in registros:
            for h in _headers_sin_fijos(list((r.datos or {}).keys())):
                if h in vistos:
                    continue
                vistos.add(h)
                headers.append(h)

        resultado = {
            "total": len(registros_payload),
            "ultima_actualizacion": (log.finalizado_en or log.iniciado_en) if log else None,
            "headers": headers,
            "registros": registros_payload,
        }

        _cache_listar[key] = (time.monotonic(), resultado)
        return resultado

    @staticmethod
    async def listar_paginado(
        ctx: ContextoAplicacion,
        pagina: int = 1,
        tamanio: int = 100,
        filtro_wo: str | None = None,
    ) -> dict:
        """Devuelve registros con paginación servidor para carga rápida."""
        from app.documents.soporte_solicitud_fabrica import SoporteSolicitudFabricaSyncLog

        registros, total = await SoporteSolicitudesFabricaRepository.listar_paginado(
            ctx.codigos, pagina=pagina, tamanio=tamanio, filtro_wo=filtro_wo
        )

        registros_payload = [
            {
                "id": str(r.id),
                "aplicacion_id": r.aplicacion_id,
                "fila_origen": r.fila_origen,
                "lider": r.lider,
                "squad": r.squad,
                "datos": r.datos,
                "sincronizado_en": r.sincronizado_en,
            }
            for r in registros
        ]

        log = await SoporteSolicitudFabricaSyncLog.find(
            {"$or": [{"aplicacion_id": {"$in": ctx.codigos}}, {"aplicacion_id": "__todas__"}]}
        ).sort("-iniciado_en").first_or_none()

        # Headers: usar cache si existe, sino calcular de esta página
        key = _cache_key(ctx.codigos)
        cached = _cache_listar.get(key)
        if cached:
            headers = cached[1].get("headers", [])
        else:
            headers_set: set[str] = set()
            headers_list: list[str] = []
            headers_log = _headers_sin_fijos(list(log.headers_excel or COLUMNAS_OBJETIVO)) if log else _headers_sin_fijos(COLUMNAS_OBJETIVO)
            for h in headers_log:
                if h not in headers_set:
                    headers_set.add(h)
                    headers_list.append(h)
            for r in registros:
                for h in _headers_sin_fijos(list((r.datos or {}).keys())):
                    if h not in headers_set:
                        headers_set.add(h)
                        headers_list.append(h)
            headers = headers_list

        return {
            "total": total,
            "pagina": pagina,
            "tamanio": tamanio,
            "total_paginas": (total + tamanio - 1) // tamanio,
            "ultima_actualizacion": (log.finalizado_en or log.iniciado_en) if log else None,
            "headers": headers,
            "registros": registros_payload,
        }

    @staticmethod
    async def resumen(ctx: ContextoAplicacion) -> dict:
        """Campos clave por registro vía agregación con proyección en Mongo.

        No hidrata documentos Beanie ni trae los ~65 campos de ``datos``: se
        proyectan en la base los ~10 que consumen los dashboards. Resultado
        cacheado en memoria (TTL corto) e invalidado al sincronizar/editar.
        """
        key = _cache_key(ctx.codigos)
        ahora = time.monotonic()
        cached = _cache_resumen.get(key)
        if cached and (ahora - cached[0]) < _CACHE_TTL:
            return cached[1]

        pipeline = [
            {"$match": {"aplicacion_id": {"$in": ctx.codigos}}},
            {"$project": _RESUMEN_PROJECTION},
        ]
        docs = await SoporteSolicitudFabrica.aggregate(pipeline).to_list()

        resumidos = []
        for doc in docs:
            datos = doc.get("datos") or {}
            resumidos.append({
                "id": str(doc["_id"]),
                "lider": doc.get("lider"),
                "squad": doc.get("squad"),
                "Work_Order_ID": datos.get("Work Order ID", ""),
                "Fecha_Fin_Real": datos.get("Fecha_Fin_Real", ""),
                "Horas_Estimadas": datos.get("Horas_Estimadas", ""),
                "Horas_Aprobadas": datos.get("Horas_Aprobadas", ""),
                "Minutos_Aprobados": datos.get("Minutos_Aprobados", ""),
                "Horas_Reales": datos.get("Horas_Reales", ""),
                "Status_WO": datos.get("Status WO", ""),
                "Assigned_To": datos.get("Assigned To", ""),
                "Estado_ANS_Oportunidad": datos.get("Estado_ANS_Oportunidad", ""),
                "Estado_ANS_Cumplimiento": datos.get("Estado_ANS_Cumplimiento", ""),
                "Estado_ANS_inicio_trabajo": datos.get("Estado_ANS_inicio_trabajo", ""),
            })

        log = await SoporteSolicitudFabricaSyncLog.find(
            {"$or": [{"aplicacion_id": {"$in": ctx.codigos}}, {"aplicacion_id": "__todas__"}]}
        ).sort("-iniciado_en").first_or_none()

        resultado = {
            "total": len(resumidos),
            "ultima_actualizacion": (log.finalizado_en or log.iniciado_en) if log else None,
            "registros": resumidos,
        }
        _cache_resumen[key] = (time.monotonic(), resultado)
        return resultado

    @staticmethod
    async def datos_ans(
        ctx: ContextoAplicacion,
        filtro_wo: str | None = None,
        filtro_assigned: str | None = None,
        filtro_ano: str | None = None,
        filtro_mes: str | None = None,
    ) -> dict:
        """Consulta directa MongoDB con proyección — solo campos ANS."""
        import re as _re

        query: dict = {"aplicacion_id": {"$in": ctx.codigos}}
        if filtro_wo:
            query["datos.Work Order ID"] = {"$regex": _re.escape(filtro_wo), "$options": "i"}
        if filtro_assigned:
            query["datos.Assigned To"] = {"$regex": f"^{_re.escape(filtro_assigned)}$", "$options": "i"}
        if filtro_ano and filtro_mes:
            mes_pad = filtro_mes.zfill(2)
            query["datos.Fecha_Fin_Real"] = {"$regex": f"^{_re.escape(filtro_ano)}-{mes_pad}"}
        elif filtro_ano:
            query["datos.Fecha_Fin_Real"] = {"$regex": f"^{_re.escape(filtro_ano)}"}
        elif filtro_mes:
            mes_pad = filtro_mes.zfill(2)
            query["datos.Fecha_Fin_Real"] = {"$regex": f"^\\d{{4}}-{mes_pad}"}

        projection = {
            "_id": 1, "lider": 1, "squad": 1,
            "datos.Work Order ID": 1, "datos.Fecha_Fin_Real": 1,
            "datos.Assigned To": 1, "datos.Status WO": 1,
            "datos.Estado_ANS_Oportunidad": 1, "datos.Estado_ANS_Cumplimiento": 1,
            "datos.Estado_ANS_inicio_trabajo": 1,
            "datos.Se_levanto_ANS_Oportunidad": 1, "datos.Observaciones_ANS_Oportunidad": 1,
            "datos.Se_levanto_ANS_Cumplimiento": 1, "datos.Observaciones_ANS_Cumplimiento": 1,
            "datos.Se_levanto_ANS_inicio_trabajo": 1, "datos.Observaciones_ANS_inicio_trabajo": 1,
        }

        pipeline = [
            {"$match": query},
            {"$project": projection},
        ]
        resultados = await SoporteSolicitudFabrica.aggregate(pipeline).to_list()

        registros_ans = []
        for doc in resultados:
            datos = doc.get("datos") or {}
            registros_ans.append({
                "id": str(doc["_id"]),
                "lider": doc.get("lider", ""),
                "squad": doc.get("squad", ""),
                "datos": {
                    "Work Order ID": datos.get("Work Order ID", ""),
                    "Fecha_Fin_Real": datos.get("Fecha_Fin_Real", ""),
                    "Assigned To": datos.get("Assigned To", ""),
                    "Status WO": datos.get("Status WO", ""),
                    "Estado_ANS_Oportunidad": datos.get("Estado_ANS_Oportunidad", ""),
                    "Estado_ANS_Cumplimiento": datos.get("Estado_ANS_Cumplimiento", ""),
                    "Estado_ANS_inicio_trabajo": datos.get("Estado_ANS_inicio_trabajo", ""),
                    "Se_levanto_ANS_Oportunidad": datos.get("Se_levanto_ANS_Oportunidad", ""),
                    "Observaciones_ANS_Oportunidad": datos.get("Observaciones_ANS_Oportunidad", ""),
                    "Se_levanto_ANS_Cumplimiento": datos.get("Se_levanto_ANS_Cumplimiento", ""),
                    "Observaciones_ANS_Cumplimiento": datos.get("Observaciones_ANS_Cumplimiento", ""),
                    "Se_levanto_ANS_inicio_trabajo": datos.get("Se_levanto_ANS_inicio_trabajo", ""),
                    "Observaciones_ANS_inicio_trabajo": datos.get("Observaciones_ANS_inicio_trabajo", ""),
                },
            })
        return {"total": len(registros_ans), "registros": registros_ans}

    @staticmethod
    def _pipeline_wo_unicas(ctx: ContextoAplicacion) -> list[dict]:
        """Pipeline base del dashboard: una fila por ``Work Order ID`` (la primera
        por ``fila_origen``), con ``ci/asgrp/lider/status`` recortados y ``tasks``
        (nombres distintos no vacíos de Task Name 10/20/30, en orden)."""

        def txt(ruta: str) -> dict:
            return {"$trim": {"input": {"$toString": {"$ifNull": [ruta, ""]}}}}

        return [
            {"$match": ctx.filtro()},
            {"$project": {
                "fila_origen": 1,
                "wo": txt("$datos.Work Order ID"),
                "ci": txt("$datos.CI"),
                "asgrp": txt("$datos.ASGRP"),
                "lider_reg": txt("$lider"),
                "lider_dat": txt("$datos.Lider"),
                "status": txt("$datos.Status WO"),
                "t": [txt(f"$datos.Task Name {n}") for n in (10, 20, 30)],
                "fecha": {"$substrCP": [txt("$datos.Fecha_Fin_Real"), 0, 10]},
            }},
            {"$match": {"wo": {"$ne": ""}}},
            {"$sort": {"fila_origen": 1, "_id": 1}},
            {"$group": {
                "_id": "$wo",
                "ci": {"$first": "$ci"},
                "asgrp": {"$first": "$asgrp"},
                "lider_reg": {"$first": "$lider_reg"},
                "lider_dat": {"$first": "$lider_dat"},
                "status": {"$first": "$status"},
                "t": {"$first": "$t"},
                "fecha": {"$first": "$fecha"},
            }},
            {"$project": {
                "_id": 0,
                "wo": "$_id",
                "ci": 1,
                "asgrp": 1,
                "status": 1,
                "fecha": 1,
                "lider": {"$cond": [{"$ne": ["$lider_reg", ""]}, "$lider_reg", "$lider_dat"]},
                "tasks": {"$reduce": {
                    "input": {"$filter": {"input": "$t", "as": "x", "cond": {"$ne": ["$$x", ""]}}},
                    "initialValue": [],
                    "in": {"$cond": [
                        {"$in": ["$$this", "$$value"]},
                        "$$value",
                        {"$concatArrays": ["$$value", ["$$this"]]},
                    ]},
                }},
            }},
        ]

    @staticmethod
    def _etapas_filtros_dashboard(
        lider: list[str] | None = None,
        task: list[str] | None = None,
        ci: list[str] | None = None,
        asgrp: list[str] | None = None,
        fecha_fin_real_desde: str | None = None,
        fecha_fin_real_hasta: str | None = None,
    ) -> list[dict]:
        """Etapas ``$match`` sobre las WO únicas (se aplican antes de agrupar).

        ``(Sin dato)``/``(Sin task)`` coinciden con vacíos. El rango de
        ``Fecha_Fin_Real`` (ISO ``YYYY-MM-DD``, inclusivo) excluye WO sin fecha."""
        cond: dict = {}
        for campo, valores in (("lider", lider), ("ci", ci), ("asgrp", asgrp)):
            if valores:
                cond[campo] = {"$in": ["" if v == SIN_DATO else v for v in valores]}
        etapas: list[dict] = []
        if cond:
            etapas.append({"$match": cond})
        if task:
            alternativas: list[dict] = []
            reales = [v for v in task if v != SIN_TASK]
            if len(reales) != len(task):
                alternativas.append({"tasks": {"$size": 0}})
            if reales:
                alternativas.append({"tasks": {"$in": reales}})
            etapas.append({"$match": {"$or": alternativas}})
        if fecha_fin_real_desde or fecha_fin_real_hasta:
            rango: dict = {"$regex": r"^\d{4}-\d{2}-\d{2}$"}
            if fecha_fin_real_desde:
                rango["$gte"] = fecha_fin_real_desde
            if fecha_fin_real_hasta:
                rango["$lte"] = fecha_fin_real_hasta
            etapas.append({"$match": {"fecha": rango}})
        return etapas

    @staticmethod
    async def dashboard_opciones(ctx: ContextoAplicacion) -> dict:
        """Valores distintos (ordenados, sin filtros) para poblar los selectores."""
        pipeline = SoporteSolicitudesFabricaService._pipeline_wo_unicas(ctx) + [
            {"$facet": {
                "lideres": [{"$group": {"_id": "$lider"}}],
                "asgrp": [{"$group": {"_id": "$asgrp"}}],
                "ci": [{"$group": {"_id": "$ci"}}],
                "tasks": [{"$unwind": "$tasks"}, {"$group": {"_id": "$tasks"}}],
            }},
        ]
        res = await SoporteSolicitudFabrica.aggregate(pipeline).to_list()
        f = res[0] if res else {}

        def valores(clave: str) -> list[str]:
            vistos = {d["_id"] for d in f.get(clave, []) if d.get("_id")}
            return sorted(vistos, key=lambda s: (s.casefold(), s))

        return {
            "lideres": valores("lideres"),
            "tasks": valores("tasks"),
            "asgrp": valores("asgrp"),
            "ci": valores("ci"),
        }

    @staticmethod
    async def dashboard_agregado(
        ctx: ContextoAplicacion,
        lider: list[str] | None = None,
        task: list[str] | None = None,
        ci: list[str] | None = None,
        asgrp: list[str] | None = None,
        fecha_fin_real_desde: str | None = None,
        fecha_fin_real_hasta: str | None = None,
    ) -> dict:
        """Conteos del dashboard de soporte agregados en MongoDB (solo cifras)."""

        def conteo(campo: str, sin: str) -> list[dict]:
            return [
                {"$group": {
                    "_id": {"$cond": [{"$eq": [f"${campo}", ""]}, sin, f"${campo}"]},
                    "cantidad": {"$sum": 1},
                }},
                {"$project": {"_id": 0, "nombre": "$_id", "cantidad": 1}},
                {"$sort": {"cantidad": -1, "nombre": 1}},
            ]

        pipeline = SoporteSolicitudesFabricaService._pipeline_wo_unicas(ctx) + (
            SoporteSolicitudesFabricaService._etapas_filtros_dashboard(
                lider, task, ci, asgrp, fecha_fin_real_desde, fecha_fin_real_hasta
            )
        ) + [
            {"$facet": {
                "total": [{"$count": "n"}],
                "lideres": conteo("lider", SIN_DATO),
                "asgrp": conteo("asgrp", SIN_DATO),
                "ci": conteo("ci", SIN_DATO),
                "tasks": [
                    {"$project": {"tasks": {"$cond": [
                        {"$eq": [{"$size": "$tasks"}, 0]}, [SIN_TASK], "$tasks"]}}},
                    {"$unwind": "$tasks"},
                    {"$group": {"_id": "$tasks", "cantidad": {"$sum": 1}}},
                    {"$project": {"_id": 0, "nombre": "$_id", "cantidad": 1}},
                    {"$sort": {"cantidad": -1, "nombre": 1}},
                ],
            }},
        ]
        res = await SoporteSolicitudFabrica.aggregate(pipeline).to_list()
        f = res[0] if res else {}
        total = f.get("total") or []
        return {
            "total_wo": total[0]["n"] if total else 0,
            "lideres": f.get("lideres", []),
            "tasks": f.get("tasks", []),
            "asgrp": f.get("asgrp", []),
            "ci": f.get("ci", []),
        }

    @staticmethod
    async def dashboard_detalle(
        ctx: ContextoAplicacion,
        dimension: str,
        valor: str | None,
        lider: list[str] | None = None,
        task: list[str] | None = None,
        ci: list[str] | None = None,
        asgrp: list[str] | None = None,
        fecha_fin_real_desde: str | None = None,
        fecha_fin_real_hasta: str | None = None,
    ) -> dict:
        """WO (campos mínimos) de una dimensión. ``valor=None`` devuelve todas las
        WO únicas; ``(Sin dato)``/``(Sin task)`` seleccionan las vacías. Los
        filtros opcionales se combinan (AND) con ``dimension``/``valor``."""
        campo = "lider" if dimension == "lider" else dimension
        etapas: list[dict] = SoporteSolicitudesFabricaService._etapas_filtros_dashboard(
            lider, task, ci, asgrp, fecha_fin_real_desde, fecha_fin_real_hasta
        )
        if valor is not None:
            if dimension == "task":
                if valor == SIN_TASK:
                    etapas.append({"$match": {"tasks": {"$size": 0}}})
                else:
                    etapas.append({"$match": {"tasks": valor}})
            else:
                etapas.append({"$match": {campo: "" if valor == SIN_DATO else valor}})
        pipeline = SoporteSolicitudesFabricaService._pipeline_wo_unicas(ctx) + etapas + [
            {"$project": {
                "wo": 1, "ci": 1, "asgrp": 1, "lider": 1, "status": 1,
                "task": {"$reduce": {
                    "input": "$tasks",
                    "initialValue": "",
                    "in": {"$cond": [
                        {"$eq": ["$$value", ""]},
                        "$$this",
                        {"$concat": ["$$value", ", ", "$$this"]},
                    ]},
                }},
            }},
            {"$sort": {"wo": 1}},
        ]
        wos = await SoporteSolicitudFabrica.aggregate(pipeline).to_list()
        return {"dimension": dimension, "valor": valor, "total": len(wos), "wos": wos}

    @staticmethod
    async def actualizar_detalle_ans(
        ctx: ContextoAplicacion,
        registro_id: str,
        tipo: str,
        se_levanto_ans: bool | None = None,
        observaciones: str | None = None,
    ) -> dict:
        """Actualiza el detalle de ANS (``tipo``: cumplimiento o inicio de
        trabajo) de un registro visible para ``ctx``. Invalida la caché de
        ``listar``/``listar_paginado`` tras guardar."""
        campos = ANS_DETALLE_CAMPOS.get(tipo)
        if campos is None:
            raise ValueError("Tipo de ANS no válido.")

        registro = await SoporteSolicitudesFabricaRepository.obtener(registro_id, ctx.codigos)
        if registro is None:
            raise ValueError("Registro de soporte no encontrado.")

        datos = dict(registro.datos or {})
        if se_levanto_ans is not None:
            datos[campos["levantado"]] = "SI" if se_levanto_ans else "NO"
        if observaciones is not None:
            datos[campos["observaciones"]] = observaciones.strip()

        registro.datos = datos
        await SoporteSolicitudesFabricaRepository.guardar(registro)
        _cache_invalidar()

        return {
            "id": str(registro.id),
            "aplicacion_id": registro.aplicacion_id,
            "fila_origen": registro.fila_origen,
            "lider": registro.lider,
            "squad": registro.squad,
            "datos": registro.datos,
            "sincronizado_en": registro.sincronizado_en,
        }

    @staticmethod
    async def previsualizar(
        ctx: ContextoAplicacion,
        contenido_excel: bytes,
        nombre_archivo: str | None = None,
    ) -> dict:
        """Valida un Excel cargado a mano sin escribir nada: cuántas filas son
        válidas, cuántas tienen error y por qué motivo (para revisar antes de
        confirmar ``sincronizar``)."""
        if not contenido_excel:
            raise ValueError("El archivo cargado está vacío.")
        resultado = await SoporteSolicitudesFabricaService._parsear_y_validar(contenido_excel, ctx.codigos)
        errores = [
            {"fila": e.fila, "lider": e.lider, "squad": e.squad, "motivo": e.motivo}
            for e in resultado["errores"]
        ]
        return {
            "fuente_url": "archivo_local",
            "archivo": nombre_archivo or DEFAULT_ARCHIVO_NOMBRE,
            "total_encontrados": resultado["total_encontrados"],
            "registros_validos": len(resultado["validos"]),
            "registros_con_error": len(resultado["errores"]),
            "registros_que_seran_cargados": len(resultado["validos"]),
            "registros_que_no_seran_cargados": len(resultado["errores"]),
            "errores": errores,
        }

    @staticmethod
    async def sincronizar(
        ctx: ContextoAplicacion,
        contenido_excel: bytes,
        nombre_archivo: str | None = None,
    ) -> dict:
        """Valida un Excel cargado a mano y, si hay filas válidas, reemplaza los
        registros de las aplicaciones de ``ctx`` (``reemplazar_por_aplicacion``).
        Registra la corrida en ``SoporteSolicitudFabricaSyncLog`` y devuelve el
        resumen (creados, con error, motivo de cada error)."""
        inicio = datetime.now(UTC)
        url = "archivo_local"
        if not contenido_excel:
            raise ValueError("El archivo cargado está vacío.")
        try:
            resultado = await SoporteSolicitudesFabricaService._parsear_y_validar(contenido_excel, ctx.codigos)
            filas_por_aplicacion: dict[str, list[dict]] = {codigo: [] for codigo in ctx.codigos}
            for fila in resultado["validos"]:
                app = str(fila.get("aplicacion_id") or "")
                if app in filas_por_aplicacion:
                    filas_por_aplicacion[app].append(fila)

            creados = await SoporteSolicitudesFabricaRepository.reemplazar_por_aplicacion(filas_por_aplicacion)
            _cache_invalidar()
            fin = datetime.now(UTC)
            duracion_ms = int((fin - inicio).total_seconds() * 1000)
            log_app_id = "__todas__" if ctx.modo_consolidado else ctx.codigo

            log = SoporteSolicitudFabricaSyncLog(
                aplicacion_id=log_app_id,
                estado="exitoso",
                fuente_url=url,
                archivo=nombre_archivo or DEFAULT_ARCHIVO_NOMBRE,
                total_encontrados=resultado["total_encontrados"],
                validos=len(resultado["validos"]),
                con_error=len(resultado["errores"]),
                cargados=creados,
                omitidos=len(resultado["errores"]),
                duracion_ms=duracion_ms,
                headers_excel=resultado["headers"],
                iniciado_en=inicio,
                finalizado_en=fin,
                errores=resultado["errores"],
            )
            await log.insert()

            return {
                "sync_id": str(log.id),
                "total_procesados": resultado["total_encontrados"],
                "registros_creados": creados,
                "registros_omitidos": len(resultado["errores"]),
                "tiempo_ejecucion_ms": duracion_ms,
            }
        except Exception as exc:  # noqa: BLE001
            fin = datetime.now(UTC)
            duracion_ms = int((fin - inicio).total_seconds() * 1000)
            logger.exception("Error sincronizando Solicitudes Fábrica")
            log_app_id = "__todas__" if ctx.modo_consolidado else ctx.codigo
            log = SoporteSolicitudFabricaSyncLog(
                aplicacion_id=log_app_id,
                estado="fallido",
                fuente_url=url,
                archivo=nombre_archivo or DEFAULT_ARCHIVO_NOMBRE,
                total_encontrados=0,
                validos=0,
                con_error=0,
                cargados=0,
                omitidos=0,
                duracion_ms=duracion_ms,
                headers_excel=[],
                iniciado_en=inicio,
                finalizado_en=fin,
                error_general=str(exc),
                errores=[],
            )
            await log.insert()
            raise

    @staticmethod
    async def localizar_archivo_carga_automatica() -> tuple[Path | None, str | None]:
        """Localiza el Excel de la carga automática en la carpeta configurada.

        Devuelve ``(ruta_archivo, None)`` si lo encontró, o ``(None, motivo)`` con
        un mensaje específico: sin ruta configurada, carpeta inexistente/sin acceso
        (la ruta la resuelve el servidor, no el PC del usuario) o archivo ausente
        (listando los ``.xls*`` presentes).
        """
        cfg = await Configuracion.find_one(Configuracion.clave == CLAVE_RUTA_CARGA_LOCAL)
        ruta = (cfg.valor or "").strip() if cfg else ""
        if not ruta:
            return None, (
                "No hay una ruta de carga configurada. Defínala en "
                "Configuración > Carga de Excel."
            )

        carpeta = Path(ruta)
        try:
            carpeta_ok = carpeta.is_dir()
        except OSError:
            carpeta_ok = False
        if not carpeta_ok:
            return None, (
                f"La carpeta '{ruta}' no existe o el servidor no tiene acceso a ella. "
                "La ruta la resuelve el servidor (IIS), no el PC del usuario: debe ser "
                "una ruta visible y con permisos de lectura desde el servidor."
            )

        candidatos_lower = {n.lower() for n in DEFAULT_ARCHIVO_CANDIDATOS}
        try:
            presentes = sorted(
                p.name
                for p in carpeta.iterdir()
                if p.is_file() and p.suffix.lower().startswith(".xls")
            )
        except OSError:
            return None, (
                f"El servidor no pudo leer el contenido de la carpeta '{ruta}'. "
                "Verifique los permisos de lectura."
            )
        for nombre in presentes:
            if nombre.lower() in candidatos_lower:
                return carpeta / nombre, None

        esperados = " / ".join(DEFAULT_ARCHIVO_CANDIDATOS)
        listado = ", ".join(presentes) if presentes else "ninguno"
        return None, (
            f"No se encontró '{esperados}' en '{ruta}'. "
            f"Archivos Excel presentes en la carpeta: {listado}."
        )

    @staticmethod
    async def sincronizar_automatico() -> dict | None:
        """Ejecutada por el scheduler (cada hora en punto): busca el Excel en la
        carpeta configurada en Configuración > Carga de Excel y lo sincroniza
        sin pedir confirmación. Los registros con error simplemente se omiten
        (igual que `sincronizar`); quedan registrados en el log para que la
        persona los revise y haga una carga manual si hace falta.

        Devuelve None si no hay ruta configurada o no se encontró el archivo
        (no se considera un error: simplemente no había nada que cargar). Para
        conocer el motivo, ver ``localizar_archivo_carga_automatica``.
        """
        archivo_encontrado, motivo = (
            await SoporteSolicitudesFabricaService.localizar_archivo_carga_automatica()
        )
        if archivo_encontrado is None:
            logger.info("Carga automática de Solicitudes Fábrica: %s", motivo)
            return None

        contenido = archivo_encontrado.read_bytes()
        apps = await Aplicacion.find(Aplicacion.activa == True).to_list()  # noqa: E712
        codigos = [a.codigo for a in apps]
        if not codigos:
            return None
        ctx = ContextoAplicacion(codigos, modo_consolidado=True)
        return await SoporteSolicitudesFabricaService.sincronizar(
            ctx, contenido_excel=contenido, nombre_archivo=archivo_encontrado.name
        )

    @staticmethod
    async def ultima_sincronizacion(ctx: ContextoAplicacion) -> dict | None:
        """Última sincronización (manual o automática) visible desde este contexto."""
        codigos_validos = ["__todas__", *ctx.codigos]
        log = (
            await SoporteSolicitudFabricaSyncLog.find(In(SoporteSolicitudFabricaSyncLog.aplicacion_id, codigos_validos))
            .sort("-iniciado_en")
            .first_or_none()
        )
        if log is None:
            return None
        return {
            "sync_id": str(log.id),
            "estado": log.estado,
            "archivo": log.archivo,
            "total_encontrados": log.total_encontrados,
            "validos": log.validos,
            "con_error": log.con_error,
            "cargados": log.cargados,
            "omitidos": log.omitidos,
            "iniciado_en": log.iniciado_en,
            "finalizado_en": log.finalizado_en,
            "error_general": log.error_general,
            "errores": [e.model_dump() for e in log.errores],
        }

    @staticmethod
    async def descargar_errores_csv(ctx: ContextoAplicacion, sync_id: str) -> bytes:
        """CSV (UTF-8 con BOM) de las filas que fallaron en la sincronización
        ``sync_id``, una por fila con su motivo. ``NoEncontrado`` si la
        sincronización no existe o no es visible para ``ctx``."""
        log = await SoporteSolicitudFabricaSyncLog.get(sync_id)
        if log is None or (log.aplicacion_id not in ctx.codigos and log.aplicacion_id != "__todas__"):
            raise NoEncontrado("Sincronización no encontrada.")
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(["Fila", "Líder", "Squad", "Motivo"])
        for e in log.errores:
            writer.writerow([e.fila, e.lider or "", e.squad or "", e.motivo])
        return out.getvalue().encode("utf-8-sig")
