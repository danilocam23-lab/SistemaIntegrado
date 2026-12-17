# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Facturación: cifras para la vista Valores de proyecto."""
from fastapi import APIRouter, Depends

from app.documents.soporte_solicitud_fabrica import SoporteSolicitudFabrica
from app.documents.wo_facturada import WoFacturada
from app.middleware.aplicacion import ContextoAplicacion, contexto_aplicacion
from app.security.deps import permiso
from app.services.carga_equipo import parsear_horas
from app.services.soporte_solicitudes_fabrica_service import parsear_fecha_wo

router = APIRouter(prefix="/facturacion", tags=["facturacion"])


async def _facturadas_por_mes() -> dict[tuple[int, int], dict]:
    """Agrega ``WoFacturada`` (global) por año/mes de ``fecha_operacion`` en MongoDB."""
    pipeline: list[dict] = [
        {"$match": {"fecha_operacion": {"$type": "date"}}},
        {
            "$group": {
                "_id": {
                    "ano": {"$year": "$fecha_operacion"},
                    "mes": {"$month": "$fecha_operacion"},
                },
                "ocs": {"$addToSet": "$oc_suin"},
                "horas": {"$sum": {"$toDouble": {"$ifNull": ["$horas_aprobadas", 0]}}},
            }
        },
        {
            "$project": {
                "horas": 1,
                "cantidad_oc": {
                    "$size": {
                        "$filter": {
                            "input": "$ocs",
                            "as": "oc",
                            "cond": {
                                "$and": [
                                    {"$ne": ["$$oc", None]},
                                    {"$ne": [{"$trim": {"input": {"$toString": "$$oc"}}}, ""]},
                                ]
                            },
                        }
                    }
                },
            }
        },
    ]
    salida: dict[tuple[int, int], dict] = {}
    cursor = await WoFacturada.get_pymongo_collection().aggregate(pipeline)
    async for d in cursor:
        salida[(d["_id"]["ano"], d["_id"]["mes"])] = d
    return salida


async def _soporte_por_mes(ctx: ContextoAplicacion) -> dict[tuple[int, int], dict]:
    """Agrega las WO de soporte por año/mes de ``Fecha_Fin_Real``.

    La fecha es texto con formatos variados, por eso se parsea en Python con el helper de WO.
    Una WO repetida en la misma aplicación (la sábana puede traer filas duplicadas) cuenta
    una sola vez: se conserva su primera fila por ``fila_origen``.
    """
    cursor = (
        SoporteSolicitudFabrica.get_pymongo_collection()
        .find(
            {**ctx.filtro(), "datos.Fecha_Fin_Real": {"$nin": [None, ""]}},
            {
                "aplicacion_id": 1,
                "datos.Work Order ID": 1,
                "datos.Fecha_Fin_Real": 1,
                "datos.Horas_Reales": 1,
                "datos.Minutos_Reales": 1,
            },
        )
        .sort([("aplicacion_id", 1), ("fila_origen", 1)])
    )
    vistas: set[tuple[str, str]] = set()
    salida: dict[tuple[int, int], dict] = {}
    async for doc in cursor:
        datos = doc.get("datos") or {}
        fecha = parsear_fecha_wo(datos.get("Fecha_Fin_Real"))
        if fecha is None:
            continue
        wo = str(datos.get("Work Order ID") or "").strip()
        if wo:
            clave = (doc.get("aplicacion_id", ""), wo)
            if clave in vistas:
                continue
            vistas.add(clave)
        fila = salida.setdefault(
            (fecha.year, fecha.month), {"wos": set(), "horas": 0.0, "minutos": 0.0}
        )
        if wo:
            fila["wos"].add(clave)
        fila["horas"] += parsear_horas(datos.get("Horas_Reales")) or 0.0
        fila["minutos"] += parsear_horas(datos.get("Minutos_Reales")) or 0.0
    return salida


@router.get("/entregas-mes-wo", dependencies=[permiso("facturacion.ver")])
async def entregas_mes_wo(ctx: ContextoAplicacion = Depends(contexto_aplicacion)) -> list[dict]:
    """Entregas por mes de aprobación WO: unión de WO facturadas (global) y WO de soporte
    (por aplicación), de la más reciente a la más antigua. No calcula valores en pesos."""
    facturadas = await _facturadas_por_mes()
    soporte = await _soporte_por_mes(ctx)
    filas = []
    for ano, mes in sorted(facturadas.keys() | soporte.keys(), reverse=True):
        f = facturadas.get((ano, mes))
        s = soporte.get((ano, mes))
        filas.append(
            {
                "ano": ano,
                "mes": mes,
                "cantidad_oc_suin": int(f["cantidad_oc"]) if f else 0,
                "horas_aprobadas": round(float(f["horas"]), 4) if f else 0.0,
                "cantidad_wo": len(s["wos"]) if s else 0,
                "horas_reales": round(s["horas"], 4) if s else 0.0,
                "minutos_reales": round(s["minutos"], 4) if s else 0.0,
            }
        )
    return filas
