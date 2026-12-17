# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""WO facturadas de Soporte: consulta y carga desde Excel."""
import re
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from pymongo.errors import OperationFailure

from app.db import obtener_cliente
from app.documents.base import ahora
from app.documents.usuario import Usuario
from app.documents.wo_facturada import WoFacturada
from app.middleware.aplicacion import ContextoAplicacion, contexto_aplicacion, contexto_escritura
from app.security.deps import permiso, usuario_actual

router = APIRouter(prefix="/wo-facturadas", tags=["wo-facturadas"])
_VER = permiso("soporte.wo_facturadas.ver")
_EDITAR = permiso("soporte.wo_facturadas.editar")

MAX_FILAS = 5000
_EPOCA_EXCEL = datetime(1899, 12, 30)
_CAMPOS_TEXTO = (
    "area", "oc_suin", "pantalla", "tipo_requerimiento", "aplicacion", "acta_aceptacion",
)
_CAMPOS = (
    *_CAMPOS_TEXTO, "fecha_operacion", "numero_devoluciones", "horas_aprobadas", "costo_oc",
)


class CargaIn(BaseModel):
    archivo: str
    hoja: str
    modo: Literal["completo", "por_mes"]
    filas: list[dict[str, Any]]


def _vacio(v: Any) -> bool:
    return v is None or (isinstance(v, str) and not v.strip())


def _texto(v: Any) -> str | None:
    if _vacio(v):
        return None
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def _fecha(v: Any) -> datetime | None:
    """Fecha ISO (YYYY-MM-DD[THH:MM[:SS]]) o serial numérico de Excel."""
    if _vacio(v):
        return None
    if isinstance(v, bool):
        raise ValueError("fecha inválida")
    if isinstance(v, (int, float)):
        if not 0 < v < 2958466:
            raise ValueError("serial de fecha fuera de rango")
        return (_EPOCA_EXCEL + timedelta(days=float(v))).replace(tzinfo=UTC)
    txt = str(v).strip()
    try:
        f = datetime.fromisoformat(txt.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError(f"fecha inválida '{txt}'") from None
    return f if f.tzinfo else f.replace(tzinfo=UTC)


def _decimal(v: Any) -> Decimal | None:
    """Decimal colombiano (punto de miles, coma decimal); quita ``$`` y espacios."""
    if _vacio(v):
        return None
    if isinstance(v, bool):
        raise ValueError("número inválido")
    if isinstance(v, (int, float)):
        return Decimal(str(v))
    txt = re.sub(r"[\s$]", "", str(v))
    if "," in txt and "." in txt:
        # El último separador que aparece es el decimal; el otro es de miles.
        if txt.rfind(",") > txt.rfind("."):
            txt = txt.replace(".", "").replace(",", ".")
        else:
            txt = txt.replace(",", "")
    else:
        sep = "," if "," in txt else "." if "." in txt else None
        if sep is not None:
            entera, _, resto = txt.rpartition(sep)
            if txt.count(sep) > 1:
                txt = txt.replace(sep, "")  # varios iguales: miles
            elif len(resto) == 3 and resto.isdigit() and entera.lstrip("+-") != "0":
                txt = entera + resto  # "1.500" / "12,000": miles
            else:
                txt = entera + "." + resto
    try:
        d = Decimal(txt)
    except InvalidOperation:
        raise ValueError(f"número inválido '{v}'") from None
    if not d.is_finite():
        raise ValueError(f"número inválido '{v}'")
    return d


def _entero(v: Any) -> int | None:
    if _vacio(v):
        return None
    if isinstance(v, bool):
        raise ValueError("entero inválido")
    if isinstance(v, int):
        return v
    try:
        d = _decimal(v)
    except ValueError:
        raise ValueError(f"entero inválido '{v}'") from None
    if d is None or d != d.to_integral_value():
        raise ValueError(f"entero inválido '{v}'")
    return int(d)


def _validar(filas: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict]]:
    """Valida todas las filas. Devuelve (filas limpias, errores); fila = fila del Excel."""
    validas: list[dict[str, Any]] = []
    errores: list[dict] = []
    for i, fila in enumerate(filas):
        if all(_vacio(fila.get(c)) for c in _CAMPOS):
            continue
        num = i + 2
        dato: dict[str, Any] = {c: _texto(fila.get(c)) for c in _CAMPOS_TEXTO}
        conversores = (
            ("fecha_operacion", _fecha),
            ("numero_devoluciones", _entero),
            ("horas_aprobadas", _decimal),
            ("costo_oc", _decimal),
        )
        for campo, fn in conversores:
            try:
                dato[campo] = fn(fila.get(campo))
            except ValueError as exc:
                errores.append({"fila": num, "mensaje": f"{campo}: {exc}"})
        validas.append({"_fila": num, **dato})
    return validas, errores


def _salida(doc: WoFacturada) -> dict:
    """Decimales como número JSON (float), fechas ISO 8601."""
    d = doc.model_dump(mode="json", exclude={"id", "revision_id"})
    d["id"] = str(doc.id)
    return d


@router.get("", dependencies=[_VER])
async def listar(ctx: ContextoAplicacion = Depends(contexto_aplicacion)):
    """WO facturadas de la aplicación activa (o consolidado), más recientes primero."""
    docs = await WoFacturada.find(ctx.filtro()).sort("-fecha_operacion").to_list()
    return [_salida(d) for d in docs]


async def _reemplazar(app_id: str, nuevos: list[WoFacturada], lote: str) -> int:
    """Reemplaza todo lo de la aplicación; transacción si el entorno la admite."""
    filtro = {"aplicacion_id": app_id}
    try:
        async with obtener_cliente().start_session() as session:
            async with await session.start_transaction():
                res = await WoFacturada.find(filtro).delete(session=session)
                await WoFacturada.insert_many(nuevos, session=session)
                return res.deleted_count if res else 0
    except OperationFailure as exc:
        if exc.code != 20:  # 20 = no es replica set/mongos: sin transacciones
            raise
    # Sin transacciones: insertar primero y borrar después lo de otros lotes.
    await WoFacturada.insert_many(nuevos)
    res = await WoFacturada.find({**filtro, "lote_id": {"$ne": lote}}).delete()
    return res.deleted_count if res else 0


@router.post("/carga", dependencies=[_EDITAR])
async def cargar(
    body: CargaIn,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    usuario: Usuario = Depends(usuario_actual),
):
    """Carga masiva desde Excel. Valida todo antes de escribir (422 sin escribir nada)."""
    if len(body.filas) > MAX_FILAS:
        return JSONResponse(
            status_code=422,
            content={"errores": [{"fila": 0, "mensaje": f"Máximo {MAX_FILAS} filas por carga"}]},
        )
    validas, errores = _validar(body.filas)
    if not errores and not validas:
        errores.append({"fila": 0, "mensaje": "El archivo no tiene filas con datos"})
    if errores:
        return JSONResponse(status_code=422, content={"errores": errores})

    lote = uuid.uuid4().hex
    marca = ahora()
    nuevos = [
        WoFacturada(
            aplicacion_id=ctx.codigo,
            **{k: v for k, v in f.items() if k != "_fila"},
            cargado_por=usuario.email,
            cargado_en=marca,
            archivo=body.archivo,
            hoja=body.hoja,
            lote_id=lote,
        )
        for f in validas
    ]
    if body.modo == "completo":
        eliminadas = await _reemplazar(ctx.codigo, nuevos, lote)
    else:
        await WoFacturada.insert_many(nuevos)
        eliminadas = 0
    return {"modo": body.modo, "insertadas": len(nuevos), "eliminadas": eliminadas}
