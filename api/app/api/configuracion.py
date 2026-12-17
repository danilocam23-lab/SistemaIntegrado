# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Router de configuración (parámetros clave/valor globales del proyecto).

Los parámetros de configuración son globales: no están segmentados por squad.
"""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.documents.configuracion import Configuracion
from app.documents.usuario import Usuario
from app.security.deps import (
    permiso,
    tiene_permiso,
    usuario_actual,
)
from app.services.auditoria import RutaAuditada

# F1.1 (ADR-0008 S1): GET /api/configuracion no exigía ningún tipo de
# autenticación; ahora todo el router exige, como mínimo, JWT válido.
router = APIRouter(
    prefix="/configuracion", tags=["configuracion"], dependencies=[Depends(usuario_actual)],
    route_class=RutaAuditada,
)

_APP_GLOBAL = "global"

CLAVE_TEMA_ESTACIONAL = "tema_estacional"
TEMAS_ESTACIONALES_VALIDOS = ("auto", "ninguno", "navidad", "halloween", "amor_amistad")


# Claves de configuración editables con un permiso de Facturación (sin admin.configuracion.editar):
# clave -> permiso que basta para guardarla. Ninguna otra clave se abre.
CLAVE_ANS_DESCONTADOS_MANUAL = "facturacion.ans_descontados.manual_rows"
CLAVE_GENERAL_MANUAL = "facturacion.general.manual_rows"
PERMISOS_POR_CLAVE: dict[str, str] = {
    CLAVE_ANS_DESCONTADOS_MANUAL: "facturacion.ans_descontados.editar",
    CLAVE_GENERAL_MANUAL: "facturacion.general.editar",
}


class ConfigIn(BaseModel):
    valor: str
    grupo: str = "general"


@router.get("")
async def listar():
    return await Configuracion.find_all().sort("grupo").to_list()


@router.put("/{clave}")
async def guardar(
    clave: str,
    datos: ConfigIn,
    usuario: Usuario = Depends(usuario_actual),
):
    """Crea o actualiza un parámetro de configuración global.

    Exige ``admin.configuracion.editar``; para las claves de filas manuales de Facturación
    (``PERMISOS_POR_CLAVE``) basta su permiso de edición.
    """
    if not await tiene_permiso(usuario, "admin.configuracion.editar") and not (
        clave in PERMISOS_POR_CLAVE
        and await tiene_permiso(usuario, PERMISOS_POR_CLAVE[clave])
    ):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Falta el permiso: admin.configuracion.editar"
        )
    if clave == CLAVE_TEMA_ESTACIONAL:
        normalizado = datos.valor.strip().lower()
        if normalizado not in TEMAS_ESTACIONALES_VALIDOS:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                f"Valor inválido para '{CLAVE_TEMA_ESTACIONAL}'. Valores válidos: "
                + ", ".join(TEMAS_ESTACIONALES_VALIDOS),
            )
        datos = datos.model_copy(update={"valor": normalizado})
    config = await Configuracion.find_one(
        Configuracion.aplicacion_id == _APP_GLOBAL,
        Configuracion.clave == clave,
    )
    if config is None:
        # También buscar por clave sin importar aplicacion_id (migración de registros viejos)
        config = await Configuracion.find_one(Configuracion.clave == clave)
    if config is None:
        config = Configuracion(
            aplicacion_id=_APP_GLOBAL, clave=clave, valor=datos.valor, grupo=datos.grupo
        )
        await config.insert()
    else:
        config.aplicacion_id = _APP_GLOBAL
        config.valor = datos.valor
        config.grupo = datos.grupo
        config.marcar_actualizado()
        await config.save()
    return config


@router.delete("/{clave}", status_code=status.HTTP_204_NO_CONTENT)
async def eliminar(
    clave: str,
    _: object = permiso("admin.configuracion.editar"),
) -> None:
    """Elimina un parámetro de configuración."""
    config = await Configuracion.find_one(Configuracion.clave == clave)
    if config is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Parámetro no encontrado")
    await config.delete()
