# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""DTOs del catálogo Seguimiento Hitss."""
from datetime import datetime

from pydantic import BaseModel, field_validator


def _limpiar(valor: str) -> str:
    return valor.strip()


class SeguimientoHitssCategoriaIn(BaseModel):
    """Alta/reemplazo (POST, PUT)."""

    categoria: str
    ejemplo_real: str = ""

    @field_validator("categoria")
    @classmethod
    def _categoria_obligatoria(cls, v: str) -> str:
        v = _limpiar(v)
        if not v:
            raise ValueError("La categoría es obligatoria")
        return v

    @field_validator("ejemplo_real", mode="before")
    @classmethod
    def _ejemplo_limpio(cls, v: object) -> object:
        if v is None:
            return ""
        return _limpiar(v) if isinstance(v, str) else v


class SeguimientoHitssCategoriaPatch(BaseModel):
    """Edición parcial (PATCH): solo se actualizan los campos enviados."""

    categoria: str | None = None
    ejemplo_real: str | None = None

    @field_validator("categoria")
    @classmethod
    def _categoria_no_vacia(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = _limpiar(v)
        if not v:
            raise ValueError("La categoría es obligatoria")
        return v

    @field_validator("ejemplo_real")
    @classmethod
    def _ejemplo_limpio(cls, v: str | None) -> str | None:
        return None if v is None else _limpiar(v)


class SeguimientoHitssCategoriaOut(BaseModel):
    id: str
    aplicacion_id: str
    categoria: str
    ejemplo_real: str
    creado_en: datetime
    actualizado_en: datetime
