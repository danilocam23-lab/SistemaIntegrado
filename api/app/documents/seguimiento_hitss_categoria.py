# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Colección operativa: catálogo de categorías de Seguimiento Hitss."""
from pymongo import ASCENDING, IndexModel

from app.documents.base import DocumentoOperativo


class SeguimientoHitssCategoria(DocumentoOperativo):
    """Categoría de seguimiento Hitss con un ejemplo real (texto libre, puede ser largo)."""

    categoria: str
    ejemplo_real: str = ""

    class Settings:
        name = "seguimiento_hitss_categorias"
        indexes = [
            IndexModel(
                [("aplicacion_id", ASCENDING), ("categoria", ASCENDING)],
                name="ix_app_categoria_unico",
                unique=True,
            ),
        ]
