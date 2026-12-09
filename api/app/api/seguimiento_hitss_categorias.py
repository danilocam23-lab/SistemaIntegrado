# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Router del catálogo Seguimiento Hitss (pestaña de /configuracion)."""
from beanie import PydanticObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status
from pymongo.errors import DuplicateKeyError

from app.documents.bitacora import Bitacora
from app.documents.seguimiento_hitss_categoria import SeguimientoHitssCategoria
from app.documents.usuario import Usuario
from app.middleware.aplicacion import ContextoAplicacion, contexto_aplicacion, contexto_escritura
from app.schemas.seguimiento_hitss_categoria import (
    SeguimientoHitssCategoriaIn,
    SeguimientoHitssCategoriaOut,
    SeguimientoHitssCategoriaPatch,
)
from app.security.deps import permiso, usuario_actual

router = APIRouter(
    prefix="/seguimiento-hitss-categorias", tags=["seguimiento-hitss-categorias"]
)

_NO_ENCONTRADA = "Categoría de Seguimiento Hitss no encontrada"
_DUPLICADA = "Ya existe una categoría con ese nombre en esta aplicación"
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


async def _obtener(item_id: str, ctx: ContextoAplicacion) -> SeguimientoHitssCategoria:
    try:
        oid = PydanticObjectId(item_id)
    except (InvalidId, TypeError) as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, _NO_ENCONTRADA) from exc
    doc = await SeguimientoHitssCategoria.find_one({"_id": oid, **ctx.filtro()})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, _NO_ENCONTRADA)
    return doc


async def _existe_duplicado(
    categoria: str, ctx: ContextoAplicacion, excluir: PydanticObjectId | None = None
) -> bool:
    filtro: dict = {**ctx.filtro(), "categoria": categoria}
    if excluir is not None:
        filtro["_id"] = {"$ne": excluir}
    return await SeguimientoHitssCategoria.find_one(filtro) is not None


@router.get(
    "",
    response_model=list[SeguimientoHitssCategoriaOut],
    dependencies=[permiso("admin.configuracion.ver")],
)
async def listar(ctx: ContextoAplicacion = Depends(contexto_aplicacion)):
    docs = await SeguimientoHitssCategoria.find(ctx.filtro()).sort("categoria").to_list()
    return [_salida(d) for d in docs]


async def _registrar(
    ctx: ContextoAplicacion,
    doc: SeguimientoHitssCategoria,
    accion: str,
    descripcion: str,
    usuario: Usuario,
) -> None:
    await Bitacora(
        aplicacion_id=ctx.codigo,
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
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    usuario: Usuario = Depends(usuario_actual),
):
    if await _existe_duplicado(datos.categoria, ctx):
        raise HTTPException(status.HTTP_409_CONFLICT, _DUPLICADA)
    doc = SeguimientoHitssCategoria(aplicacion_id=ctx.codigo, **datos.model_dump())
    try:
        await doc.insert()
    except DuplicateKeyError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, _DUPLICADA) from exc
    await _registrar(
        ctx, doc, "crear", f"Categoría de Seguimiento Hitss '{doc.categoria}' creada", usuario
    )
    return _salida(doc)


async def _aplicar(
    item_id: str, cambios: dict, ctx: ContextoAplicacion, usuario: Usuario
) -> SeguimientoHitssCategoriaOut:
    doc = await _obtener(item_id, ctx)
    nueva = cambios.get("categoria")
    if nueva is not None and await _existe_duplicado(nueva, ctx, excluir=doc.id):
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
            ctx,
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
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    usuario: Usuario = Depends(usuario_actual),
):
    return await _aplicar(item_id, datos.model_dump(), ctx, usuario)


@router.patch(
    "/{item_id}",
    response_model=SeguimientoHitssCategoriaOut,
    dependencies=[permiso("admin.configuracion.editar")],
)
async def editar(
    item_id: str,
    datos: SeguimientoHitssCategoriaPatch,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    usuario: Usuario = Depends(usuario_actual),
):
    return await _aplicar(
        item_id, datos.model_dump(exclude_unset=True, exclude_none=True), ctx, usuario
    )


@router.delete(
    "/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[permiso("admin.configuracion.editar")],
)
async def eliminar(
    item_id: str,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    usuario: Usuario = Depends(usuario_actual),
) -> None:
    doc = await _obtener(item_id, ctx)
    await doc.delete()
    await _registrar(
        ctx, doc, "eliminar", f"Categoría de Seguimiento Hitss '{doc.categoria}' eliminada", usuario
    )
