# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Colección operativa NÚCLEO: requerimientos.

Unifica el Requerimiento + SolicitudCotizacion del Liquidador con el
project_catalog del Workload Manager. La solicitud y las entregas (con su
facturación) se modelan como documentos embebidos.
"""
from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, Any
from uuid import uuid4

from bson import Decimal128
from pydantic import BaseModel, BeforeValidator, Field, PlainSerializer
from pymongo import ASCENDING, DESCENDING, IndexModel

from app.documents.base import DocumentoOperativo
from app.documents.enums import (
    AnsResultado,
    EstadoFacturacion,
    Tipificacion,
    TipoCosto,
)


def _decimal128_a_decimal(v: Any) -> Any:
    """Convierte Decimal128 de MongoDB a Decimal de Python."""
    if isinstance(v, Decimal128):
        return v.to_decimal()
    return v


MongoDecimal = Annotated[
    Decimal,
    BeforeValidator(_decimal128_a_decimal),
    PlainSerializer(lambda x: float(x), return_type=float, when_used="json"),
]


class Facturacion(BaseModel):
    """Facturación de una entrega (documento embebido 1:1)."""

    mes_facturacion: datetime | None = None
    estado: EstadoFacturacion | None = None
    fecha_aprobacion_factura: datetime | None = None
    valor_facturado: MongoDecimal | None = None


class Entrega(BaseModel):
    """Entrega de un requerimiento (documento embebido)."""

    numero: int
    horas: MongoDecimal | None = None
    porcentaje: MongoDecimal | None = None
    fecha_comprometida: datetime | None = None
    fecha_recepcion: datetime | None = None
    fecha_cargue: datetime | None = None
    fecha_aprobacion: datetime | None = None
    fecha_ejecucion: datetime | None = None
    estado: str | None = None
    observaciones: str | None = None  # Observaciones EPM
    observaciones_hitss: str | None = None
    tipificacion: Tipificacion | None = None
    mes_aprobacion: str | None = None
    ans_entrega: AnsResultado | None = None
    se_levanto_ans: bool | None = None
    observaciones_ans: str | None = None
    # `garantia` / `numero_garantia` cuentan las vueltas de rechazo/reentrega previas a la
    # aprobación; NO afectan la facturación (una entrega rechazada y luego aprobada se factura).
    garantia: bool = False
    numero_garantia: int | None = None
    # Trabajo realmente no facturable (p. ej. garantía correctiva posterior a la aprobación).
    no_facturable: bool = False
    acta_trabajo_id: str | None = None
    orden_compra_id: str | None = None
    facturacion: Facturacion | None = None


class Solicitud(BaseModel):
    """Solicitud de cotización (documento embebido 1:1 en el requerimiento)."""

    codigo_sc: str
    fecha_solicitud: datetime | None = None
    aplicativo_id: str | None = None
    squad_id: str | None = None
    lt_hitss_id: str | None = None
    lt_epm_id: str | None = None
    scrum_id: str | None = None
    analista_requerimientos_id: str | None = None
    tipo_costo: TipoCosto | None = None
    estado: str | None = None
    anio_tarifa: int | None = None
    tecnologia: str | None = None
    tarifa_id: str | None = None


def _nuevo_id_seguimiento() -> str:
    return uuid4().hex


class SeguimientoEpm(BaseModel):
    """Registro inmutable del historial de Seguimiento EPM (documento embebido)."""

    id: str = Field(default_factory=_nuevo_id_seguimiento)
    fecha: datetime = Field(default_factory=lambda: datetime.now(UTC))
    usuario: str
    texto: str


class EntregaSiguienteAnio(BaseModel):
    """Entrega informativa planificada para el siguiente año (documento embebido)."""

    id: str = Field(default_factory=_nuevo_id_seguimiento)
    horas: MongoDecimal = Field(default=Decimal(0), ge=0, allow_inf_nan=False)
    fecha_entrega_comprometida: datetime | None = None
    fecha_real_entrega: datetime | None = None
    # Mes del año (1-12) en que NO se trabajarán esas horas; opcional (sin migración).
    mes_no_trabajo: int | None = Field(default=None, ge=1, le=12)
    creado_en: datetime = Field(default_factory=lambda: datetime.now(UTC))


class Requerimiento(DocumentoOperativo):
    codigo_req: str
    nombre: str | None = None
    solicitud: Solicitud
    estado: str
    total_horas_estimadas: MongoDecimal | None = None
    # Horas estimadas en la primera estimación; informativo, opcional (sin migración).
    horas_estimadas_inicialmente: MongoDecimal | None = Field(
        default=None, ge=0, allow_inf_nan=False
    )
    # Entregas del siguiente año (varias; "Guardar" agrega). No participan en liquidación ni ANS.
    entregas_siguiente_anio: list[EntregaSiguienteAnio] = []
    # Campos legacy (un solo registro); se conservan por datos existentes.
    horas_siguiente_anio: MongoDecimal | None = Field(default=None, ge=0, allow_inf_nan=False)
    fecha_entrega_comprometida_siguiente_anio: datetime | None = None
    fecha_real_entrega_siguiente_anio: datetime | None = None
    fecha_real_entrega_estimacion: datetime | None = None
    ans_estimacion: AnsResultado | None = None
    fecha_solicitud_acta: datetime | None = None
    fecha_limite: datetime | None = None
    ans_acta: AnsResultado | None = None
    se_levanto_ans: bool | None = None
    observaciones_ans: str | None = None
    reemplaza_a_id: str | None = None
    seguimiento: str | None = None  # Seguimiento Hitss
    # Espejo del último registro de ``seguimientos_epm`` (lo leen ANS y EntregasActas);
    # ya no se edita a mano.
    seguimiento_epm: str | None = None
    # Historial en orden de inserción (el más reciente es el último).
    seguimientos_epm: list[SeguimientoEpm] = []
    tipificacion: Tipificacion | None = None
    # Nombres de categorías del catálogo SeguimientoHitssCategoria ("Otra" es fija).
    categorias_seguimiento: list[str] = []
    categoria_otra: str | None = None  # Texto de "¿Cuál?" cuando se elige "Otra"
    monto_pactado: MongoDecimal | None = None
    acta_trabajo: str | None = None
    id_azure_hitss: int | None = None
    cantidad_entregas: int = 0
    # Campos provenientes del Workload Manager (project_catalog).
    categoria_id: str | None = None
    developers_asignados: list[str] = []
    fecha_inicio: datetime | None = None
    fecha_fin: datetime | None = None
    entregas: list[Entrega] = []

    class Settings:
        name = "requerimientos"
        indexes = [
            IndexModel(
                [
                    ("aplicacion_id", ASCENDING),
                    ("codigo_req", ASCENDING),
                    ("solicitud.squad_id", ASCENDING),
                    ("solicitud.codigo_sc", ASCENDING),
                ],
                unique=True,
                name="uq_app_req_squad_sc",
            ),
            IndexModel(
                [("aplicacion_id", ASCENDING), ("estado", ASCENDING)],
                name="ix_app_estado",
            ),
            IndexModel(
                [("aplicacion_id", ASCENDING), ("creado_en", DESCENDING)],
                name="ix_app_creado_en",
            ),
        ]
