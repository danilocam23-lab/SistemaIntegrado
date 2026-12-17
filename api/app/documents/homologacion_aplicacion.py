# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Colección global: homologación del texto de "Aplicación" (WO facturadas) a un squad."""
from pymongo import ASCENDING, IndexModel

from app.documents.base import DocumentoBase


class HomologacionAplicacion(DocumentoBase):
    """Asocia un texto de aplicación del Excel con el código de una ``Aplicacion``."""

    valor_normalizado: str
    valor: str
    aplicacion_codigo: str
    actualizado_por: str | None = None

    class Settings:
        name = "homologaciones_aplicacion"
        indexes = [
            IndexModel(
                [("valor_normalizado", ASCENDING)], unique=True, name="uq_homologacion_valor"
            )
        ]
