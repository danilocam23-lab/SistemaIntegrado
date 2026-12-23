# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""WO de reemplazo o con inconsistencias (Soporte).

Cada registro guarda las horas aprobadas y la fecha ``End Assignment Task 30`` de la WO, leídas
siempre en el servidor desde ``soporte_solicitudes_fabrica`` (nunca se confía en el cliente).
Datos por aplicación (multi-tenant): todo filtra con ``ctx.filtro()``.
"""
import re
from decimal import Decimal
from typing import Any

from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel
from pymongo.errors import DuplicateKeyError

from app.documents.soporte_solicitud_fabrica import CAMPO_FECHA_WO, SoporteSolicitudFabrica
from app.documents.usuario import Usuario
from app.documents.wo_reemplazo import WoReemplazo
from app.middleware.aplicacion import ContextoAplicacion, contexto_aplicacion, contexto_escritura
from app.security.deps import permiso, usuario_actual
from app.services.carga_equipo import minutos_aprobados

router = APIRouter(prefix="/soporte/wo-reemplazos", tags=["soporte"])
_VER = permiso("soporte.wo_reemplazos.ver")
_EDITAR = permiso("soporte.wo_reemplazos.editar")

MINIMO_BUSQUEDA = 3
MAXIMO_RESULTADOS = 20
_CAMPO_WO = "datos.Work Order ID"


class WoReemplazoIn(BaseModel):
    work_order_id: str
    observacion: str = ""


class WoReemplazoPatch(BaseModel):
    observacion: str | None = None
    refrescar: bool = False


def _salida(doc: WoReemplazo) -> dict:
    return {
        "id": str(doc.id),
        "work_order_id": doc.work_order_id,
        "horas_aprobadas": float(doc.horas_aprobadas),
        "end_assignment_task_30": doc.end_assignment_task_30,
        "observacion": doc.observacion,
        "creado_en": doc.creado_en.isoformat(),
        "actualizado_en": doc.actualizado_en.isoformat(),
    }


def _horas(datos: dict) -> float:
    """Horas aprobadas de la WO: horas + minutos/60 (los minutos son el resto, no el total)."""
    return round(minutos_aprobados(datos) / 60, 4)


def _fecha_texto(datos: dict) -> str | None:
    return str(datos.get(CAMPO_FECHA_WO) or "").strip() or None


async def _leer_fuente(ctx: ContextoAplicacion, wo: str) -> dict | None:
    """``datos`` de la primera fila de la WO en Solicitudes Fábrica (dentro del tenant)."""
    doc = await SoporteSolicitudFabrica.get_pymongo_collection().find_one(
        {**ctx.filtro(), _CAMPO_WO: wo}, {"datos": 1}, sort=[("fila_origen", 1)]
    )
    return None if doc is None else (doc.get("datos") or {})


def _id_valido(valor: str) -> PydanticObjectId:
    try:
        return PydanticObjectId(valor)
    except Exception:  # noqa: BLE001 - id mal formado
        raise HTTPException(404, "WO de reemplazo no encontrada") from None


async def _obtener(ctx: ContextoAplicacion, id_: str) -> WoReemplazo:
    doc = await WoReemplazo.find_one({"_id": _id_valido(id_), **ctx.filtro()})
    if doc is None:
        raise HTTPException(404, "WO de reemplazo no encontrada")
    return doc


@router.get("", dependencies=[_VER])
async def listar(ctx: ContextoAplicacion = Depends(contexto_aplicacion)) -> list[dict]:
    """WO de reemplazo de la aplicación, más recientes primero."""
    docs = await WoReemplazo.find(ctx.filtro()).sort("-creado_en").to_list()
    return [_salida(d) for d in docs]


@router.get("/buscar-wo", dependencies=[_VER])
async def buscar_wo(
    wo: str = Query(..., min_length=MINIMO_BUSQUEDA),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> list[dict]:
    """Busca WO en Solicitudes Fábrica por ``Work Order ID`` (contiene, sin mayúsculas).

    Hay una fila por tarea: se agrupa por WO (primera fila por ``fila_origen``) y se devuelven
    hasta 20. ``ya_registrada`` indica si ya existe como WO de reemplazo en la aplicación.
    """
    texto = wo.strip()
    if len(texto) < MINIMO_BUSQUEDA:
        raise HTTPException(422, f"Escribe al menos {MINIMO_BUSQUEDA} caracteres")
    pipeline: list[dict[str, Any]] = [
        {
            "$match": {
                **ctx.filtro(),
                _CAMPO_WO: {"$regex": re.escape(texto), "$options": "i"},
            }
        },
        {"$sort": {"fila_origen": 1}},
        {
            "$group": {
                "_id": {"app": "$aplicacion_id", "wo": f"${_CAMPO_WO}"},
                "fila": {"$first": "$fila_origen"},
                "squad": {"$first": "$squad"},
                "datos": {"$first": "$datos"},
            }
        },
        {"$sort": {"_id.wo": 1, "_id.app": 1}},
        {"$limit": MAXIMO_RESULTADOS},
    ]
    cursor = await SoporteSolicitudFabrica.get_pymongo_collection().aggregate(pipeline)
    grupos = [g async for g in cursor]
    wos = [g["_id"]["wo"] for g in grupos]
    registradas = {
        (d["aplicacion_id"], d["work_order_id"])
        async for d in WoReemplazo.get_pymongo_collection().find(
            {**ctx.filtro(), "work_order_id": {"$in": wos}},
            {"aplicacion_id": 1, "work_order_id": 1},
        )
    }
    salida = []
    for g in grupos:
        datos = g.get("datos") or {}
        app_id, wo_id = g["_id"]["app"], g["_id"]["wo"]
        salida.append(
            {
                "work_order_id": wo_id,
                "horas_aprobadas": _horas(datos),
                "end_assignment_task_30": _fecha_texto(datos),
                "squad": g.get("squad"),
                "assigned_to": datos.get("Assigned To") or None,
                "status_wo": datos.get("Status WO") or None,
                "summary": datos.get("Summary") or None,
                "ya_registrada": (app_id, wo_id) in registradas,
            }
        )
    return salida


@router.post("", status_code=201, dependencies=[_EDITAR])
async def crear(
    body: WoReemplazoIn,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    usuario: Usuario = Depends(usuario_actual),
) -> dict:
    """Registra una WO como reemplazo/inconsistencia; horas y fecha vienen de la fuente."""
    wo = body.work_order_id.strip()
    if not wo:
        raise HTTPException(422, "work_order_id es obligatorio")
    if await WoReemplazo.find_one({**ctx.filtro(), "work_order_id": wo}):
        raise HTTPException(409, "Esta WO ya está registrada")
    datos = await _leer_fuente(ctx, wo)
    if datos is None:
        raise HTTPException(404, f"No se encontró la WO '{wo}' en soporte")
    doc = WoReemplazo(
        aplicacion_id=ctx.codigo,
        work_order_id=wo,
        horas_aprobadas=Decimal(str(_horas(datos))),
        end_assignment_task_30=_fecha_texto(datos),
        observacion=body.observacion.strip(),
        creado_por=usuario.email,
        actualizado_por=usuario.email,
    )
    try:
        await doc.insert()
    except DuplicateKeyError:
        raise HTTPException(409, "Esta WO ya está registrada") from None
    return _salida(doc)


@router.patch("/{id_}", dependencies=[_EDITAR])
async def actualizar(
    id_: str,
    body: WoReemplazoPatch,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    usuario: Usuario = Depends(usuario_actual),
) -> dict:
    """Edita la observación y/o refresca horas y fecha desde Solicitudes Fábrica."""
    doc = await _obtener(ctx, id_)
    if body.observacion is not None:
        doc.observacion = body.observacion.strip()
    if body.refrescar:
        datos = await _leer_fuente(ctx, doc.work_order_id)
        if datos is None:
            raise HTTPException(404, f"No se encontró la WO '{doc.work_order_id}' en soporte")
        doc.horas_aprobadas = Decimal(str(_horas(datos)))
        doc.end_assignment_task_30 = _fecha_texto(datos)
    doc.actualizado_por = usuario.email
    doc.marcar_actualizado()
    await doc.save()
    return _salida(doc)


@router.delete("/{id_}", status_code=204, dependencies=[_EDITAR])
async def eliminar(
    id_: str,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
) -> Response:
    """Elimina el registro."""
    doc = await _obtener(ctx, id_)
    await doc.delete()
    return Response(status_code=204)
