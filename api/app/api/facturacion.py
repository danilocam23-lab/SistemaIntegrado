# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Facturación: cifras para la vista Valores de proyecto."""
from datetime import UTC, datetime
from decimal import Decimal

from fastapi import APIRouter, Depends, Path

from app.documents.homologacion_aplicacion import HomologacionAplicacion
from app.documents.soporte_solicitud_fabrica import CAMPO_FECHA_WO, SoporteSolicitudFabrica
from app.documents.wo_facturada import WoFacturada
from app.middleware.aplicacion import ContextoAplicacion, contexto_aplicacion
from app.security.deps import permiso
from app.services.carga_equipo import parsear_horas
from app.services.homologacion_aplicacion import normalizar_texto as _normalizar_texto
from app.services.soporte_solicitudes_fabrica_service import parsear_fecha_wo

router = APIRouter(prefix="/facturacion", tags=["facturacion"])


async def _filtro_aplicacion_wo(ctx: ContextoAplicacion) -> dict:
    """Filtro de ``WoFacturada`` según el selector de squad.

    Consolidado: sin filtro (cuentan todas, incluso sin aplicación o con valor desconocido).
    Aplicación concreta: las filas con ``aplicacion_id`` igual al código, más las antiguas
    sin vínculo (``aplicacion_id`` nulo) cuyo texto ``aplicacion`` normalizado coincide con
    el nombre o el código de la aplicación o con un valor homologado a ella.
    """
    if ctx.modo_consolidado:
        return {}
    objetivos = {_normalizar_texto(ctx.nombre_app), _normalizar_texto(ctx.codigo)} - {""}
    objetivos |= {
        h.valor_normalizado
        async for h in HomologacionAplicacion.find({"aplicacion_codigo": ctx.codigo})
    }
    valores = await WoFacturada.get_pymongo_collection().distinct(
        "aplicacion", {"aplicacion_id": None, "aplicacion": {"$type": "string"}}
    )
    coinciden = [v for v in valores if _normalizar_texto(v) in objetivos]
    return {
        "$or": [
            {"aplicacion_id": ctx.codigo},
            {"aplicacion_id": None, "aplicacion": {"$in": coinciden}},
        ]
    }


async def _facturadas_por_mes(ctx: ContextoAplicacion) -> dict[tuple[int, int], dict]:
    """Agrega ``WoFacturada`` por año/mes de ``fecha_operacion`` en MongoDB.

    Sigue el selector de squad por el texto ``aplicacion`` (ver ``_filtro_aplicacion_wo``).
    """
    pipeline: list[dict] = [
        {"$match": {**await _filtro_aplicacion_wo(ctx), "fecha_operacion": {"$type": "date"}}},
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
                "ocs": 1,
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


async def _wos_unicas_soporte(ctx: ContextoAplicacion):
    """Itera las WO de soporte con ``End Assignment Task 30`` válida, sin repetidas.

    La fecha es texto con formatos variados, por eso se parsea en Python con el helper de WO.
    Una WO repetida en la misma aplicación (la sábana puede traer filas duplicadas) cuenta
    una sola vez: se conserva su primera fila por ``fila_origen``. Entrega
    ``(doc, datos, fecha, wo, clave)``; ``wo`` es el ID recortado ("" si falta) y ``clave``
    ``(aplicacion_id, wo)``.
    """
    cursor = (
        SoporteSolicitudFabrica.get_pymongo_collection()
        .find(
            {**ctx.filtro(), f"datos.{CAMPO_FECHA_WO}": {"$nin": [None, ""]}},
            {
                "aplicacion_id": 1,
                "datos.Work Order ID": 1,
                f"datos.{CAMPO_FECHA_WO}": 1,
                "datos.Horas_Aprobadas": 1,
                "datos.Minutos_Aprobados": 1,
                "datos.Summary": 1,
                "datos.Assigned To": 1,
                "datos.Status WO": 1,
            },
        )
        .sort([("aplicacion_id", 1), ("fila_origen", 1)])
    )
    vistas: set[tuple[str, str]] = set()
    async for doc in cursor:
        datos = doc.get("datos") or {}
        fecha = parsear_fecha_wo(datos.get(CAMPO_FECHA_WO))
        if fecha is None:
            continue
        wo = str(datos.get("Work Order ID") or "").strip()
        clave = (doc.get("aplicacion_id", ""), wo)
        if wo:
            if clave in vistas:
                continue
            vistas.add(clave)
        yield doc, datos, fecha, wo, clave


def _minutos_aprobados(datos: dict) -> float:
    """Minutos aprobados de la WO: ``Horas_Aprobadas`` * 60 + ``Minutos_Aprobados`` (el resto)."""
    horas = parsear_horas(datos.get("Horas_Aprobadas")) or 0.0
    minutos = parsear_horas(datos.get("Minutos_Aprobados")) or 0.0
    return horas * 60 + minutos


async def _soporte_por_mes(ctx: ContextoAplicacion) -> dict[tuple[int, int], dict]:
    """Agrega las WO de soporte por año/mes de ``End Assignment Task 30``
    (ver ``_wos_unicas_soporte``)."""
    salida: dict[tuple[int, int], dict] = {}
    async for _doc, datos, fecha, wo, clave in _wos_unicas_soporte(ctx):
        fila = salida.setdefault(
            (fecha.year, fecha.month), {"wos": set(), "minutos": 0.0}
        )
        if wo:
            fila["wos"].add(clave)
        fila["minutos"] += _minutos_aprobados(datos)
    return salida


def _normalizar_oc(valor: object) -> str:
    """Identificador de OC/WO comparable: recortado y en mayúsculas."""
    return str(valor or "").strip().upper()


async def _wo_ids_soporte(ctx: ContextoAplicacion) -> set[str]:
    """``Work Order ID`` normalizados de Solicitudes Fábrica en el contexto (un solo distinct)."""
    valores = await SoporteSolicitudFabrica.get_pymongo_collection().distinct(
        "datos.Work Order ID", ctx.filtro()
    )
    return {n for n in (_normalizar_oc(v) for v in valores) if n}


async def _oc_facturadas_global() -> set[str]:
    """``oc_suin`` normalizadas de TODA ``WoFacturada`` (sin importar mes ni aplicación)."""
    valores = await WoFacturada.get_pymongo_collection().distinct("oc_suin")
    return {n for n in (_normalizar_oc(v) for v in valores) if n}


def _a_float(valor: object) -> float:
    """Convierte Decimal128/Decimal/número a float (0.0 si es nulo)."""
    if valor is None:
        return 0.0
    if hasattr(valor, "to_decimal"):
        valor = valor.to_decimal()
    return float(Decimal(str(valor)))


@router.get("/entregas-mes-wo", dependencies=[permiso("facturacion.valores_proyecto.ver")])
async def entregas_mes_wo(ctx: ContextoAplicacion = Depends(contexto_aplicacion)) -> list[dict]:
    """Entregas por mes de aprobación WO: unión de WO facturadas y WO de soporte, de la más
    reciente a la más antigua. No calcula valores en pesos.

    Las WO facturadas siguen el selector de squad con el texto ``WoFacturada.aplicacion``
    (normalizado) igual al nombre o código de la aplicación activa; en consolidado cuentan
    todas, también las que no coinciden con ninguna aplicación. Soporte usa ``ctx.filtro()``."""
    facturadas = await _facturadas_por_mes(ctx)
    soporte = await _soporte_por_mes(ctx)
    wo_ids = await _wo_ids_soporte(ctx)
    oc_facturadas = await _oc_facturadas_global()
    filas = []
    for ano, mes in sorted(facturadas.keys() | soporte.keys(), reverse=True):
        f = facturadas.get((ano, mes))
        s = soporte.get((ano, mes))
        wo_no_facturadas = (
            sum(1 for _app, wo in s["wos"] if _normalizar_oc(wo) not in oc_facturadas)
            if s
            else 0
        )
        no_encontradas = (
            {n for n in (_normalizar_oc(oc) for oc in f["ocs"]) if n} - wo_ids if f else set()
        )
        filas.append(
            {
                "ano": ano,
                "mes": mes,
                "cantidad_oc_suin": int(f["cantidad_oc"]) if f else 0,
                "horas_aprobadas": round(float(f["horas"]), 4) if f else 0.0,
                "cantidad_no_encontradas": len(no_encontradas),
                "cantidad_wo": len(s["wos"]) if s else 0,
                "cantidad_wo_no_facturadas": wo_no_facturadas,
                # Horas y minutos aprobados de soporte son una sola cifra: total de minutos / 60.
                "horas_aprobadas_wo": round(s["minutos"] / 60, 2) if s else 0.0,
            }
        )
    return filas


@router.get(
    "/entregas-mes-wo/{ano}/{mes}/no-encontradas",
    dependencies=[permiso("facturacion.valores_proyecto.ver")],
)
async def entregas_mes_wo_no_encontradas(
    ano: int = Path(ge=1900, le=9999),
    mes: int = Path(ge=1, le=12),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> list[dict]:
    """OC SUIN facturadas del mes (por ``fecha_operacion``) que no existen como
    ``Work Order ID`` en Solicitudes Fábrica, sin importar el mes de cierre de la WO.

    Usa el mismo filtro por la columna ``aplicacion`` que ``/entregas-mes-wo``. Una entrada
    por OC (normalizada): primera fecha, ``filas`` y horas aprobadas sumadas."""
    inicio = datetime(ano, mes, 1, tzinfo=UTC)
    fin = datetime(ano + (mes == 12), mes % 12 + 1, 1, tzinfo=UTC)
    filtro = {
        **await _filtro_aplicacion_wo(ctx),
        "fecha_operacion": {"$gte": inicio, "$lt": fin},
    }
    cursor = (
        WoFacturada.get_pymongo_collection()
        .find(
            filtro,
            {
                "oc_suin": 1,
                "fecha_operacion": 1,
                "aplicacion": 1,
                "area": 1,
                "pantalla": 1,
                "tipo_requerimiento": 1,
                "horas_aprobadas": 1,
            },
        )
        .sort([("fecha_operacion", 1), ("_id", 1)])
    )
    filas = [d async for d in cursor if _normalizar_oc(d.get("oc_suin"))]
    if not filas:
        return []
    wo_ids = await _wo_ids_soporte(ctx)
    salida: dict[str, dict] = {}
    for d in filas:
        clave = _normalizar_oc(d.get("oc_suin"))
        if clave in wo_ids:
            continue
        horas = _a_float(d.get("horas_aprobadas"))
        previa = salida.get(clave)
        if previa is not None:
            previa["filas"] += 1
            previa["horas_aprobadas"] = round(previa["horas_aprobadas"] + horas, 4)
            continue
        salida[clave] = {
            "oc_suin": str(d["oc_suin"]).strip(),
            "fecha_operacion": d["fecha_operacion"],
            "aplicacion": d.get("aplicacion"),
            "area": d.get("area"),
            "pantalla": d.get("pantalla"),
            "tipo_requerimiento": d.get("tipo_requerimiento"),
            "horas_aprobadas": round(horas, 4),
            "filas": 1,
        }
    return list(salida.values())


@router.get(
    "/entregas-mes-wo/{ano}/{mes}/wo-no-facturadas",
    dependencies=[permiso("facturacion.valores_proyecto.ver")],
)
async def entregas_mes_wo_no_facturadas(
    ano: int = Path(ge=1900, le=9999),
    mes: int = Path(ge=1, le=12),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> list[dict]:
    """WO de Solicitudes Fábrica cerradas en el mes (``End Assignment Task 30``)
    cuyo ``Work Order ID``
    no figura como ``oc_suin`` en ninguna ``WoFacturada`` (conjunto global).

    Deduplicadas igual que ``/entregas-mes-wo`` para que el conteo cuadre con
    ``cantidad_wo_no_facturadas``. Ordenadas por ``end_assignment_task_30``."""
    oc_facturadas = await _oc_facturadas_global()
    salida: list[dict] = []
    async for doc, datos, fecha, wo, _clave in _wos_unicas_soporte(ctx):
        if not wo or (fecha.year, fecha.month) != (ano, mes):
            continue
        if _normalizar_oc(wo) in oc_facturadas:
            continue
        salida.append(
            {
                "work_order_id": wo,
                "aplicacion_id": doc.get("aplicacion_id"),
                "summary": datos.get("Summary"),
                "assigned_to": datos.get("Assigned To"),
                "status_wo": datos.get("Status WO"),
                "end_assignment_task_30": fecha.isoformat(),
                "horas_aprobadas": round(_minutos_aprobados(datos) / 60, 2),
            }
        )
    salida.sort(key=lambda r: r["end_assignment_task_30"])
    return salida
