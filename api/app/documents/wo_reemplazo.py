# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Documento de WO de reemplazo o con inconsistencias (Soporte)."""
from pymongo import ASCENDING, IndexModel

from .base import DocumentoOperativo
from .requerimiento import MongoDecimal


class WoReemplazo(DocumentoOperativo):
    """WO marcada como reemplazo/inconsistencia, con horas y fecha leídas de la sábana."""

    work_order_id: str
    horas_aprobadas: MongoDecimal
    # Texto ISO tal cual viene de la fuente (``End Assignment Task 30``).
    end_assignment_task_30: str | None = None
    observacion: str = ""
    creado_por: str | None = None
    actualizado_por: str | None = None

    class Settings:
        name = "wo_reemplazos"
        indexes = [
            IndexModel(
                [("aplicacion_id", ASCENDING), ("work_order_id", ASCENDING)],
                name="ix_wo_reemplazo_app_wo",
                unique=True,
            ),
        ]
