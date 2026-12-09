# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Colección operativa: vacaciones aprobadas aplicadas a Capacidades (ADR-0014).

Sirve de clave de idempotencia (``id_solicitud`` único global: un ID de Forms identifica
una sola respuesta) y de registro de auditoría de lo descontado.
"""
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any

from bson import Decimal128
from pydantic import BaseModel, BeforeValidator
from pymongo import ASCENDING, IndexModel

from app.documents.base import DocumentoOperativo


def _decimal128_a_decimal(v: Any) -> Any:
    if isinstance(v, Decimal128):
        return v.to_decimal()
    return v


MongoDecimal = Annotated[Decimal, BeforeValidator(_decimal128_a_decimal)]


class VacacionMes(BaseModel):
    """Tramo de la vacación dentro de un mes y su efecto en la fila de Capacidad."""

    mes: str  # 'YYYY-MM'
    desde: datetime
    hasta: datetime
    dias_habiles: int
    horas_descontadas: MongoDecimal
    horas_antes: MongoDecimal
    horas_despues: MongoDecimal
    capacidad_id: str
    creada: bool = False  # True si la fila de Capacidad la creó esta integración


class Vacacion(DocumentoOperativo):
    id_solicitud: str
    estado: str = "procesando"  # 'procesando' | 'aplicada'
    persona_id: str
    email: str
    fecha_inicio: datetime
    fecha_fin: datetime
    aprobador: str | None = None
    meses: list[VacacionMes] = []
    total_dias: int = 0
    total_horas: MongoDecimal = Decimal(0)

    class Settings:
        name = "vacaciones"
        indexes = [
            IndexModel([("id_solicitud", ASCENDING)], unique=True, name="ux_id_solicitud"),
        ]
