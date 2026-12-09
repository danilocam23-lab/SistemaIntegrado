# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Router de asignaciones de carga de trabajo (proyectos y sprints embebidos)."""
import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date, datetime

from beanie import PydanticObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator

from app.documents.asignacion import Asignacion, Proyecto
from app.documents.base import ahora
from app.documents.categoria import Categoria
from app.documents.persona import Persona
from app.documents.requerimiento import Requerimiento
from app.documents.usuario import Usuario
from app.middleware.aplicacion import ContextoAplicacion, contexto_aplicacion, contexto_escritura
from app.repositories.personas_repository import filtro_personas_visibles
from app.security.deps import permiso
from app.services.carga_equipo import (
    calcular_carga,
    es_estado_activo,
    estados_requerimientos,
    ids_requerimientos,
    mes_valido,
    tipo_asignacion,
)
from app.services.sync_catalogo import sincronizar_requerimiento_a_carga
from app.services.vigencia import a_fecha_logica

router = APIRouter(prefix="/asignaciones", tags=["asignaciones"])

# Serializa validar+guardar por (aplicación, persona) para que el tope del 100% no se
# supere con dos escrituras concurrentes (lectura-validación-escritura no es atómica).
# Basta un candado en memoria: la API corre como proceso único de uvicorn en IIS. Si algún
# día se escala a varios procesos/workers habría que pasar a un candado distribuido.
_candados: dict[tuple[str, str], asyncio.Lock] = {}


@asynccontextmanager
async def _candado_personas(aplicacion_id: str, *personas: str) -> AsyncIterator[None]:
    """Bloquea a las personas dadas (sin repetir) en orden determinista, evitando
    interbloqueos cuando un PUT cambia de persona."""
    candados = [
        _candados.setdefault((aplicacion_id, pid), asyncio.Lock()) for pid in sorted(set(personas))
    ]
    adquiridos: list[asyncio.Lock] = []
    try:
        for c in candados:
            await c.acquire()
            adquiridos.append(c)
        yield
    finally:
        for c in reversed(adquiridos):
            c.release()


class AsignacionIn(BaseModel):
    persona_id: str
    categoria_id: str
    total_porcentaje: float = Field(default=0, ge=0, le=100)
    estado: str = "active"
    activo: bool = True
    prioridad: bool = False
    fecha_inicio: date | datetime | None = None
    proyectos: list[Proyecto] = []

    @field_validator("fecha_inicio")
    @classmethod
    def _fecha_a_medianoche(cls, valor: date | datetime | None) -> datetime | None:
        """Normaliza a medianoche (fecha lógica), como el resto de fechas de vigencia."""
        if valor is None:
            return None
        dia = a_fecha_logica(valor)
        return datetime(dia.year, dia.month, dia.day)


def _oid(valor: str, etiqueta: str) -> PydanticObjectId:
    """Convierte un id recibido en el cuerpo; mal formado => 422."""
    try:
        return PydanticObjectId(valor)
    except (InvalidId, TypeError):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, f"{etiqueta} con formato inválido"
        ) from None


async def _validar_referencias(
    ctx: ContextoAplicacion,
    persona_id: str,
    categoria_id: str,
    proyectos: list[Proyecto],
    excluir_id: PydanticObjectId | None = None,
) -> None:
    """Valida que persona y requerimientos existan en la aplicación activa, y que
    la categoría exista (es una colección global, no filtra por aplicación: ver
    api/app/api/categorias.py). La persona admite visibilidad cross-squad (ver
    repositories/personas_repository.py). Responde 404 sin revelar datos ajenos
    y 409 si se duplica persona+requerimiento, tanto dentro del cuerpo como
    contra otras asignaciones de la persona."""
    filtro = ctx.filtro()
    if await Persona.find_one(
        {**filtro_personas_visibles(ctx), "_id": _oid(persona_id, "persona_id")}
    ) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Persona no encontrada")
    # Categoria es global al sistema (no tiene aplicacion_id por squad): se busca
    # únicamente por _id, igual que hacen los propios endpoints de categorias.py.
    if await Categoria.get(_oid(categoria_id, "categoria_id")) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Categoría no encontrada")

    req_ids = [p.requerimiento_id for p in proyectos if p.requerimiento_id]
    if len(set(req_ids)) != len(req_ids):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Requerimiento repetido en los proyectos de la asignación"
        )
    if not req_ids:
        return
    oids = [_oid(r, "requerimiento_id") for r in req_ids]
    existentes = await Requerimiento.find({**filtro, "_id": {"$in": oids}}).count()
    if existentes != len(oids):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Requerimiento no encontrado")

    consulta = {**filtro, "persona_id": persona_id, "proyectos.requerimiento_id": {"$in": req_ids}}
    if excluir_id is not None:
        consulta["_id"] = {"$ne": excluir_id}
    if await Asignacion.find_one(consulta) is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "La persona ya tiene una asignación con alguno de esos requerimientos",
        )


async def _validar_tope(
    ctx: ContextoAplicacion,
    persona_id: str,
    proyectos: list[Proyecto],
    porcentaje: float,
    excluir: Asignacion | None = None,
) -> None:
    """409 si la persona superaría el 100% en requerimientos activos.

    Solo aplica si la asignación resultante es de un requerimiento activo. Se permite
    bajar (o mantener) a quien ya estaba por encima del 100%."""
    otras = await Asignacion.find(
        {**ctx.filtro(), "persona_id": persona_id,
         **({"_id": {"$ne": excluir.id}} if excluir is not None else {})}
    ).to_list()
    ids = {r for a in otras for r in ids_requerimientos(a.proyectos)}
    ids.update(ids_requerimientos(proyectos))
    if excluir is not None:
        ids.update(ids_requerimientos(excluir.proyectos))
    estados = await estados_requerimientos(ctx, ids)
    if not any(es_estado_activo(estados.get(i)) for i in ids_requerimientos(proyectos)):
        return
    suma_otras = sum(
        a.total_porcentaje for a in otras if tipo_asignacion(a.proyectos, estados) == "activa"
    )
    previa = suma_otras
    if (
        excluir is not None
        and excluir.persona_id == persona_id
        and tipo_asignacion(excluir.proyectos, estados) == "activa"
    ):
        previa += excluir.total_porcentaje
    nueva = suma_otras + porcentaje
    if nueva > 100 + 1e-9 and nueva > previa + 1e-9:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"La persona superaría el 100% en requerimientos activos ({nueva:g}%)",
        )


async def _obtener_propia(asignacion_id: str, ctx: ContextoAplicacion) -> Asignacion:
    """Asignación de la aplicación activa; id mal formado o ajeno => 404."""
    try:
        oid = PydanticObjectId(asignacion_id)
    except (InvalidId, TypeError):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Asignación no encontrada") from None
    asignacion = await Asignacion.get(oid)
    if asignacion is None or asignacion.aplicacion_id != ctx.codigo:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Asignación no encontrada")
    return asignacion


@router.get("", dependencies=[permiso("asignaciones.ver")])
async def listar(
    persona_id: str | None = None,
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
):
    """Lista asignaciones; opcionalmente filtra por persona.

    No filtra por ``activo``: devuelve también las inactivas, igual que la UI actual (que
    tampoco las oculta). Es comportamiento intencional; no cambiarlo sin ajustar el frontend."""
    consulta = ctx.filtro()
    if persona_id:
        consulta["persona_id"] = persona_id
    return await Asignacion.find(consulta).to_list()


@router.get("/carga", dependencies=[permiso("asignaciones.ver")])
async def carga(
    mes: str,
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    """Carga del equipo en el mes ``YYYY-MM``: horas prorrateadas de asignaciones y WO."""
    if not mes_valido(mes):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "mes debe ser YYYY-MM")
    return await calcular_carga(ctx, mes)


@router.get("/{asignacion_id}", dependencies=[permiso("asignaciones.ver")])
async def obtener(
    asignacion_id: str, ctx: ContextoAplicacion = Depends(contexto_aplicacion)
):
    asignacion = await Asignacion.get(asignacion_id)
    if asignacion is None or asignacion.aplicacion_id not in ctx.codigos:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Asignación no encontrada")
    return asignacion


@router.post("", status_code=status.HTTP_201_CREATED)
async def crear(
    datos: AsignacionIn,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    _: Usuario = permiso("asignaciones.editar"),
):
    async with _candado_personas(ctx.codigo, datos.persona_id):
        await _validar_referencias(ctx, datos.persona_id, datos.categoria_id, datos.proyectos)
        await _validar_tope(ctx, datos.persona_id, datos.proyectos, datos.total_porcentaje)
        asignacion = Asignacion(aplicacion_id=ctx.codigo, **datos.model_dump())
        await asignacion.insert()
    return asignacion


@router.put("/{asignacion_id}")
async def actualizar(
    asignacion_id: str,
    datos: AsignacionIn,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    _: Usuario = permiso("asignaciones.editar"),
):
    previa = await _obtener_propia(asignacion_id, ctx)
    # Solo se aplican los campos presentes en el cuerpo: lo omitido (prioridad,
    # proyectos, ...) se conserva tal cual.
    cambios = {c: getattr(datos, c) for c in datos.model_fields_set}
    persona_nueva = cambios.get("persona_id", previa.persona_id)
    async with _candado_personas(ctx.codigo, previa.persona_id, persona_nueva):
        # Se relee dentro del candado: el estado previo pudo cambiar mientras se esperaba.
        asignacion = await _obtener_propia(asignacion_id, ctx)
        await _validar_referencias(
            ctx,
            cambios.get("persona_id", asignacion.persona_id),
            cambios.get("categoria_id", asignacion.categoria_id),
            cambios.get("proyectos", asignacion.proyectos),
            excluir_id=asignacion.id,
        )
        await _validar_tope(
            ctx,
            cambios.get("persona_id", asignacion.persona_id),
            cambios.get("proyectos", asignacion.proyectos),
            cambios.get("total_porcentaje", asignacion.total_porcentaje),
            excluir=asignacion,
        )
        for campo, valor in cambios.items():
            setattr(asignacion, campo, valor)
        asignacion.marcar_actualizado()
        await asignacion.save()
    return asignacion


@router.patch("/{asignacion_id}/prioridad")
async def cambiar_prioridad(
    asignacion_id: str,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    _: Usuario = permiso("asignaciones.editar"),
):
    """Marca esta asignación como prioritaria para la persona y desmarca las demás."""
    asignacion = await _obtener_propia(asignacion_id, ctx)

    nueva_prioridad = not asignacion.prioridad

    if nueva_prioridad:
        # Desmarcar las demás de la misma persona en esta aplicación (un solo update).
        await Asignacion.get_pymongo_collection().update_many(
            {
                **ctx.filtro(),
                "persona_id": asignacion.persona_id,
                "_id": {"$ne": asignacion.id},
                "prioridad": True,
            },
            {"$set": {"prioridad": False, "actualizado_en": ahora()}},
        )

    asignacion.prioridad = nueva_prioridad
    asignacion.marcar_actualizado()
    await asignacion.save()
    return asignacion


@router.delete("/{asignacion_id}", status_code=status.HTTP_204_NO_CONTENT)
async def eliminar(
    asignacion_id: str,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    _: Usuario = permiso("asignaciones.editar"),
) -> None:
    asignacion = await _obtener_propia(asignacion_id, ctx)
    await asignacion.delete()


@router.post("/sincronizar/{codigo_req}")
async def sincronizar(
    codigo_req: str,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    _: Usuario = permiso("asignaciones.editar"),
) -> dict:
    """Proyecta un requerimiento sobre las asignaciones de carga de sus developers."""
    req = await Requerimiento.find_one(
        Requerimiento.aplicacion_id == ctx.codigo,
        Requerimiento.codigo_req == codigo_req,
    )
    if req is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Requerimiento no encontrado")
    creadas = await sincronizar_requerimiento_a_carga(req)
    return {"codigo_req": codigo_req, "asignaciones_sincronizadas": creadas}
