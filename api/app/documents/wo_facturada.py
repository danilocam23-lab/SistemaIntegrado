# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Documento de WO facturadas (carga desde Excel en Soporte)."""
from datetime import datetime

from pymongo import ASCENDING, DESCENDING, IndexModel

from .base import DocumentoBase
from .requerimiento import MongoDecimal


class WoFacturada(DocumentoBase):
    """Fila de la hoja de WO facturadas, aislada por aplicación."""

    aplicacion_id: str
    area: str | None = None
    oc_suin: str | None = None
    fecha_operacion: datetime | None = None
    pantalla: str | None = None
    tipo_requerimiento: str | None = None
    numero_devoluciones: int | None = None
    # Texto de la columna "Aplicación" del Excel (distinto de aplicacion_id).
    aplicacion: str | None = None
    horas_aprobadas: MongoDecimal | None = None
    acta_aceptacion: str | None = None
    costo_oc: MongoDecimal | None = None

    # Metadatos de la carga.
    cargado_por: str | None = None
    cargado_en: datetime | None = None
    archivo: str | None = None
    hoja: str | None = None
    lote_id: str | None = None

    class Settings:
        name = "wo_facturadas"
        indexes = [
            IndexModel(
                [("aplicacion_id", ASCENDING), ("fecha_operacion", DESCENDING)],
                name="ix_wo_facturada_app_fecha",
            ),
            IndexModel(
                [("aplicacion_id", ASCENDING), ("lote_id", ASCENDING)],
                name="ix_wo_facturada_app_lote",
            ),
        ]
