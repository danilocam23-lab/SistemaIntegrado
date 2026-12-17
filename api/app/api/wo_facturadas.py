# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""WO facturadas de Soporte: consulta y carga desde Excel.

Los datos son globales del proyecto (no por squad ni aplicación); solo se controlan por permiso.
"""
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
from app.security.deps import permiso, usuario_actual

router = APIRouter(prefix="/wo-facturadas", tags=["wo-facturadas"])
_VER = permiso("soporte.wo_facturadas.ver")
_EDITAR = permiso("soporte.wo_facturadas.editar")

LOTE_INSERT = 1000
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


_RE_FECHA_DMA = re.compile(
    r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})"
    r"(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\.?\s*m\.?)?)?$",
    re.IGNORECASE,
)


def _fecha_texto_dma(txt: str) -> datetime | None:
    """Texto ``dd/mm/aaaa[ HH:MM[:SS] [a. m.|p. m.|AM|PM]]`` (día primero; ``/``, ``-`` o ``.``).

    Devuelve ``None`` si no tiene esa forma y lanza ``ValueError`` si es una fecha imposible.
    La hora se conserva como hora de pared, igual que el serial de Excel (UTC nominal)."""
    m = _RE_FECHA_DMA.match(txt)
    if not m:
        return None
    dia, mes, anio, hh, mm, ss, mer = m.groups()
    h, mi, se = int(hh or 0), int(mm or 0), int(ss or 0)
    if mer:
        if not 1 <= h <= 12:
            raise ValueError("hora inválida")
        h = h % 12 + (12 if mer.lower() == "p" else 0)
    return datetime(int(anio), int(mes), int(dia), h, mi, se, tzinfo=UTC)


def _fecha(v: Any) -> datetime | None:
    """Fecha en ISO, serial de Excel o texto ``dd/mm/aaaa`` (día primero), con hora opcional."""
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
        f = _fecha_texto_dma(txt)
        if f is None:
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


_ETIQUETAS = {
    "area": "AREA", "oc_suin": "OC SUIN", "fecha_operacion": "Fecha de operación",
    "pantalla": "Pantalla", "tipo_requerimiento": "Tipo requerimiento",
    "numero_devoluciones": "Número de devoluciones", "aplicacion": "Aplicación",
    "horas_aprobadas": "Horas aprobadas", "acta_aceptacion": "Acta de aceptación",
    "costo_oc": "Costo OC",
}


def _validar(
    filas: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict], int]:
    """Valida las filas con OC SUIN. Devuelve (filas limpias, errores, omitidas sin OC).

    Las filas sin ``oc_suin`` se omiten antes de cualquier otra validación. ``fila`` es la
    posición original enviada (índice + 2, fila del Excel).
    """
    validas: list[dict[str, Any]] = []
    errores: list[dict] = []
    omitidas = 0
    for i, fila in enumerate(filas):
        if _vacio(fila.get("oc_suin")):
            omitidas += 1
            continue
        num = i + 2
        dato: dict[str, Any] = {c: _texto(fila.get(c)) for c in _CAMPOS_TEXTO}
        conversores = (
            ("fecha_operacion", _fecha, "una fecha válida"),
            ("numero_devoluciones", _entero, "un número entero válido"),
            ("horas_aprobadas", _decimal, "un número válido"),
            ("costo_oc", _decimal, "un número válido"),
        )
        for campo, fn, esperado in conversores:
            try:
                dato[campo] = fn(fila.get(campo))
            except ValueError:
                errores.append({
                    "fila": num,
                    "mensaje": f"{_ETIQUETAS[campo]}: valor {fila.get(campo)!r} no es {esperado}",
                })
        validas.append({"_fila": num, **dato})
    return validas, errores, omitidas


def _salida(doc: WoFacturada) -> dict:
    """Decimales como número JSON (float), fechas ISO 8601."""
    d = doc.model_dump(mode="json", exclude={"id", "revision_id"})
    d["id"] = str(doc.id)
    return d


@router.get("", dependencies=[_VER])
async def listar():
    """Todas las WO facturadas, más recientes primero."""
    docs = await WoFacturada.find_all().sort("-fecha_operacion").to_list()
    return [_salida(d) for d in docs]


async def _insertar(nuevos: list[WoFacturada], session: Any = None) -> None:
    """Inserta en lotes de ``LOTE_INSERT`` documentos."""
    for i in range(0, len(nuevos), LOTE_INSERT):
        await WoFacturada.insert_many(nuevos[i:i + LOTE_INSERT], session=session)


async def _reemplazar(nuevos: list[WoFacturada], lote: str) -> int:
    """Reemplaza toda la colección; transacción si el entorno la admite."""
    filtro: dict[str, Any] = {}
    try:
        async with obtener_cliente().start_session() as session:
            async with await session.start_transaction():
                res = await WoFacturada.find(filtro).delete(session=session)
                await _insertar(nuevos, session)
                return res.deleted_count if res else 0
    except OperationFailure as exc:
        if exc.code != 20:  # 20 = no es replica set/mongos: sin transacciones
            raise
    # Sin transacciones: insertar primero y borrar después lo de otros lotes.
    await _insertar(nuevos)
    res = await WoFacturada.find({**filtro, "lote_id": {"$ne": lote}}).delete()
    return res.deleted_count if res else 0


@router.post("/carga", dependencies=[_EDITAR])
async def cargar(
    body: CargaIn,
    usuario: Usuario = Depends(usuario_actual),
):
    """Carga masiva desde Excel sin límite de filas. Omite las filas sin OC SUIN.

    Valida todo antes de escribir (422 sin escribir nada).
    """
    validas, errores, omitidas = _validar(body.filas)
    if not validas:
        errores = [{"fila": 0, "mensaje": "Ninguna fila tiene OC SUIN"}]
    if errores:
        return JSONResponse(
            status_code=422,
            content={
                "errores": errores,
                "total_recibidas": len(body.filas),
                "omitidas_sin_oc": omitidas,
            },
        )

    lote = uuid.uuid4().hex
    marca = ahora()
    nuevos = [
        WoFacturada(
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
        eliminadas = await _reemplazar(nuevos, lote)
    else:
        await _insertar(nuevos)
        eliminadas = 0
    return {
        "modo": body.modo,
        "insertadas": len(nuevos),
        "eliminadas": eliminadas,
        "omitidas_sin_oc": omitidas,
    }
