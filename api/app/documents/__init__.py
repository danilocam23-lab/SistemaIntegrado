# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Modelos Beanie (colecciones MongoDB).

``ALL_DOCUMENTS`` es la lista que recibe ``init_beanie``.
"""
from app.documents.acta_trabajo import ActaTrabajo
from app.documents.aplicacion import Aplicacion
from app.documents.aplicativo import Aplicativo
from app.documents.asignacion import Asignacion
from app.documents.auditoria import Auditoria
from app.documents.azdo import (
    AzdoEsquemaItem,
    AzdoEsquemaSyncLog,
)
from app.documents.azdo_config import AzdoConfig
from app.documents.backlog_futuro import BacklogFuturo
from app.documents.bitacora import Bitacora
from app.documents.capacidad import Capacidad
from app.documents.categoria import Categoria
from app.documents.configuracion import Configuracion
from app.documents.control_horas import ControlHoras
from app.documents.endpoint_admin import EndpointAdmin
from app.documents.estimacion import Estimacion
from app.documents.evento_uso import EventoUso
from app.documents.festivo import Festivo
from app.documents.garantia_wo import GarantiaWO
from app.documents.homologacion_aplicacion import HomologacionAplicacion
from app.documents.identidad_analitica import IdentidadAnalitica
from app.documents.membresia import Membresia
from app.documents.orden_compra import OrdenCompra
from app.documents.persona import Persona
from app.documents.plan_accion import PlanAccion
from app.documents.requerimiento import Requerimiento
from app.documents.rol import Rol
from app.documents.seguimiento_hitss_categoria import SeguimientoHitssCategoria
from app.documents.soporte_solicitud_fabrica import (
    SoporteSolicitudFabrica,
    SoporteSolicitudFabricaSyncLog,
)
from app.documents.squad import Squad
from app.documents.tarifa import Tarifa
from app.documents.usuario import Usuario
from app.documents.vacacion import Vacacion
from app.documents.wo_facturada import WoFacturada
from app.documents.wo_reemplazo import WoReemplazo

ALL_DOCUMENTS = [
    # Plataforma
    Aplicacion,
    Rol,
    Usuario,
    Auditoria,
    EventoUso,
    IdentidadAnalitica,
    # Operativas — base
    Persona,
    Categoria,
    Configuracion,
    Bitacora,
    # Operativas — dominio de liquidación (Fase 3)
    Aplicativo,
    Squad,
    Tarifa,
    Festivo,
    ActaTrabajo,
    OrdenCompra,
    Requerimiento,
    SoporteSolicitudFabrica,
    SoporteSolicitudFabricaSyncLog,
    # Operativas — dominio de carga de trabajo (Fase 4)
    Asignacion,
    Capacidad,
    Estimacion,
    AzdoEsquemaItem,
    AzdoEsquemaSyncLog,
    AzdoConfig,
    GarantiaWO,
    WoFacturada,
    WoReemplazo,
    HomologacionAplicacion,
    ControlHoras,
    EndpointAdmin,
    PlanAccion,
    BacklogFuturo,
    Membresia,
    Vacacion,
    SeguimientoHitssCategoria,
]

__all__ = [
    "ALL_DOCUMENTS",
    "Aplicacion",
    "Rol",
    "Usuario",
    "Auditoria",
    "EventoUso",
    "IdentidadAnalitica",
    "Persona",
    "Categoria",
    "Configuracion",
    "Bitacora",
    "Aplicativo",
    "Squad",
    "Tarifa",
    "Festivo",
    "ActaTrabajo",
    "OrdenCompra",
    "Requerimiento",
    "SoporteSolicitudFabrica",
    "SoporteSolicitudFabricaSyncLog",
    "Asignacion",
    "Capacidad",
    "Estimacion",
    "AzdoEsquemaItem",
    "AzdoEsquemaSyncLog",
    "AzdoConfig",
    "GarantiaWO",
    "WoFacturada",
    "WoReemplazo",
    "HomologacionAplicacion",
    "ControlHoras",
    "EndpointAdmin",
    "PlanAccion",
    "BacklogFuturo",
    "Membresia",
    "Vacacion",
    "SeguimientoHitssCategoria",
]
