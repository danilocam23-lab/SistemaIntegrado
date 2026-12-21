# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Router del catálogo Seguimiento Hitss (pestaña de /configuracion).

Catálogo GLOBAL: lo comparten todos los squads (``aplicacion_id="global"``, igual que
``Configuracion``). No depende de ``X-Aplicacion`` ni del modo consolidado.
"""
from beanie import PydanticObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status
from pymongo.errors import DuplicateKeyError

from app.documents.bitacora import Bitacora
from app.documents.seguimiento_hitss_categoria import SeguimientoHitssCategoria
from app.documents.usuario import Usuario
from app.schemas.seguimiento_hitss_categoria import (
    SeguimientoHitssCategoriaIn,
    SeguimientoHitssCategoriaOut,
    SeguimientoHitssCategoriaPatch,
)
from app.security.deps import algun_permiso, permiso, usuario_actual

router = APIRouter(
    prefix="/seguimiento-hitss-categorias", tags=["seguimiento-hitss-categorias"]
)

_APP_GLOBAL = "global"
_NO_ENCONTRADA = "Categoría de Seguimiento Hitss no encontrada"
_DUPLICADA = "Ya existe una categoría con ese nombre"
_ETIQUETAS = {"categoria": "Categoría", "ejemplo_real": "Ejemplo real"}


def _salida(doc: SeguimientoHitssCategoria) -> SeguimientoHitssCategoriaOut:
    return SeguimientoHitssCategoriaOut(
        id=str(doc.id),
        aplicacion_id=doc.aplicacion_id,
        categoria=doc.categoria,
        ejemplo_real=doc.ejemplo_real,
        creado_en=doc.creado_en,
        actualizado_en=doc.actualizado_en,
    )


async def _obtener(item_id: str) -> SeguimientoHitssCategoria:
    try:
        oid = PydanticObjectId(item_id)
    except (InvalidId, TypeError) as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, _NO_ENCONTRADA) from exc
    doc = await SeguimientoHitssCategoria.find_one({"_id": oid, "aplicacion_id": _APP_GLOBAL})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, _NO_ENCONTRADA)
    return doc


async def _existe_duplicado(
    categoria: str, excluir: PydanticObjectId | None = None
) -> bool:
    filtro: dict = {"aplicacion_id": _APP_GLOBAL, "categoria": categoria}
    if excluir is not None:
        filtro["_id"] = {"$ne": excluir}
    return await SeguimientoHitssCategoria.find_one(filtro) is not None


@router.get(
    "",
    response_model=list[SeguimientoHitssCategoriaOut],
    dependencies=[algun_permiso("admin.configuracion.ver", "requerimientos.ver")],
)
async def listar():
    docs = (
        await SeguimientoHitssCategoria.find({"aplicacion_id": _APP_GLOBAL})
        .sort("categoria")
        .to_list()
    )
    return [_salida(d) for d in docs]


async def _registrar(
    doc: SeguimientoHitssCategoria,
    accion: str,
    descripcion: str,
    usuario: Usuario,
) -> None:
    await Bitacora(
        aplicacion_id=_APP_GLOBAL,
        entidad_tipo="seguimiento_hitss_categoria",
        entidad_id=str(doc.id),
        accion=accion,
        descripcion=descripcion,
        autor=usuario.email,
    ).insert()


@router.post(
    "",
    response_model=SeguimientoHitssCategoriaOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[permiso("admin.configuracion.editar")],
)
async def crear(
    datos: SeguimientoHitssCategoriaIn,
    usuario: Usuario = Depends(usuario_actual),
):
    if await _existe_duplicado(datos.categoria):
        raise HTTPException(status.HTTP_409_CONFLICT, _DUPLICADA)
    doc = SeguimientoHitssCategoria(aplicacion_id=_APP_GLOBAL, **datos.model_dump())
    try:
        await doc.insert()
    except DuplicateKeyError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, _DUPLICADA) from exc
    await _registrar(
        doc, "crear", f"Categoría de Seguimiento Hitss '{doc.categoria}' creada", usuario
    )
    return _salida(doc)


async def _aplicar(
    item_id: str, cambios: dict, usuario: Usuario
) -> SeguimientoHitssCategoriaOut:
    doc = await _obtener(item_id)
    nueva = cambios.get("categoria")
    if nueva is not None and await _existe_duplicado(nueva, excluir=doc.id):
        raise HTTPException(status.HTTP_409_CONFLICT, _DUPLICADA)
    categoria_previa = doc.categoria
    detalle: list[str] = []
    for campo, valor in cambios.items():
        anterior = getattr(doc, campo, None)
        if anterior != valor:
            etiqueta = _ETIQUETAS.get(campo, campo)
            detalle.append(f"{etiqueta}: '{anterior or ''}' → '{valor or ''}'")
        setattr(doc, campo, valor)
    doc.marcar_actualizado()
    try:
        await doc.save()
    except DuplicateKeyError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, _DUPLICADA) from exc
    if detalle:
        await _registrar(
            doc,
            "actualizar",
            f"Categoría de Seguimiento Hitss '{categoria_previa}' actualizada: "
            + "; ".join(detalle),
            usuario,
        )
    return _salida(doc)


@router.put(
    "/{item_id}",
    response_model=SeguimientoHitssCategoriaOut,
    dependencies=[permiso("admin.configuracion.editar")],
)
async def reemplazar(
    item_id: str,
    datos: SeguimientoHitssCategoriaIn,
    usuario: Usuario = Depends(usuario_actual),
):
    return await _aplicar(item_id, datos.model_dump(), usuario)


@router.patch(
    "/{item_id}",
    response_model=SeguimientoHitssCategoriaOut,
    dependencies=[permiso("admin.configuracion.editar")],
)
async def editar(
    item_id: str,
    datos: SeguimientoHitssCategoriaPatch,
    usuario: Usuario = Depends(usuario_actual),
):
    return await _aplicar(
        item_id, datos.model_dump(exclude_unset=True, exclude_none=True), usuario
    )


@router.delete(
    "/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[permiso("admin.configuracion.editar")],
)
async def eliminar(
    item_id: str,
    usuario: Usuario = Depends(usuario_actual),
) -> None:
    doc = await _obtener(item_id)
    await doc.delete()
    await _registrar(
        doc, "eliminar", f"Categoría de Seguimiento Hitss '{doc.categoria}' eliminada", usuario
    )
