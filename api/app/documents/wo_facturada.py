# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Documento de WO facturadas (carga desde Excel en Soporte)."""
from datetime import datetime

from pymongo import ASCENDING, DESCENDING, IndexModel

from .base import DocumentoBase
from .requerimiento import MongoDecimal


class WoFacturada(DocumentoBase):
    """Fila de la hoja de WO facturadas, global del proyecto."""

    # Código de la aplicación homologada (None en filas antiguas o con aplicación vacía).
    aplicacion_id: str | None = None
    area: str | None = None
    oc_suin: str | None = None
    fecha_operacion: datetime | None = None
    pantalla: str | None = None
    tipo_requerimiento: str | None = None
    numero_devoluciones: int | None = None
    # Nombre del squad homologado (filas nuevas) o texto del Excel (filas antiguas);
    # ``aplicacion_id`` guarda el código y ``aplicacion_original`` el texto del Excel.
    aplicacion: str | None = None
    aplicacion_original: str | None = None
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
            IndexModel([("fecha_operacion", DESCENDING)], name="ix_wo_facturada_fecha"),
            IndexModel([("lote_id", ASCENDING)], name="ix_wo_facturada_lote"),
        ]
