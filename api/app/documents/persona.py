# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Colección operativa: personas (directorio del dominio, por aplicación)."""
from datetime import datetime

from pymongo import ASCENDING, IndexModel

from app.documents.base import DocumentoOperativo


class Persona(DocumentoOperativo):
    """Persona del dominio: desarrollador, LT HITSS, LT EPM, etc.

    Si la persona también inicia sesión, ``usuario_id`` enlaza con su cuenta.
    """

    nombre: str
    email: str | None = None
    email_alternativo: str | None = None
    cedula: str | None = None
    codigo_empleado: str | None = None
    rol_operativo: str = "DEV"
    tipo_contratacion: str | None = None
    activo: bool = True
    # Registro de cuándo se desactivó (ahora()); el efecto es la fecha editable siguiente.
    fecha_desactivacion: datetime | None = None
    fecha_efecto_desactivacion: datetime | None = None
    # Derivado (ADR-0010): nombres de los squads con membresía vigente hoy.
    squads: list[str] = []
    es_lider_tecnico: bool = False
    permite_sobrecarga: bool = False
    usuario_id: str | None = None
    valor_persona: float = 0
    valor_perifericos: float = 0

    class Settings:
        name = "personas"
        indexes = [IndexModel([("aplicacion_id", ASCENDING), ("email", ASCENDING)], name="ix_app_email")]
