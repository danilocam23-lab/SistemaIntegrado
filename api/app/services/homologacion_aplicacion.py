# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Homologación de textos de aplicación (WO facturadas) a aplicaciones (squads)."""
import unicodedata
from collections.abc import Iterable
from typing import Literal

from app.documents.aplicacion import Aplicacion
from app.documents.homologacion_aplicacion import HomologacionAplicacion

Origen = Literal["guardada", "nombre"]


def normalizar_texto(valor: object) -> str:
    """Minúsculas, sin tildes y con espacios colapsados y recortados."""
    n = unicodedata.normalize("NFKD", str(valor or "").lower())
    n = "".join(c for c in n if not unicodedata.combining(c))
    return " ".join(n.split())


async def resolver_aplicaciones(
    valores: Iterable[object],
) -> dict[str, tuple[str | None, Origen | None]]:
    """Resuelve cada valor (por su forma normalizada) a un código de aplicación.

    Prioridad: homologación guardada, luego coincidencia con nombre o código de una
    ``Aplicacion``; si no, ``(None, None)``. Los valores vacíos se ignoran.
    """
    normas = {normalizar_texto(v) for v in valores} - {""}
    if not normas:
        return {}
    guardadas = {
        h.valor_normalizado: h.aplicacion_codigo
        async for h in HomologacionAplicacion.find({"valor_normalizado": {"$in": list(normas)}})
    }
    por_texto: dict[str, str] = {}
    async for a in Aplicacion.find_all():
        por_texto.setdefault(normalizar_texto(a.codigo), a.codigo)
        por_texto.setdefault(normalizar_texto(a.nombre), a.codigo)
    salida: dict[str, tuple[str | None, Origen | None]] = {}
    for n in normas:
        if n in guardadas:
            salida[n] = (guardadas[n], "guardada")
        elif n in por_texto:
            salida[n] = (por_texto[n], "nombre")
        else:
            salida[n] = (None, None)
    return salida
