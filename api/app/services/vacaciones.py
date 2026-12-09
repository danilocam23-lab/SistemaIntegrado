# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Vacaciones aprobadas -> descuento en Capacidades (ADR-0014).

Lo invoca la integración externa (Power Automate) sin ``X-Aplicacion``: la aplicación
destino es SIEMPRE la dueña de la persona (``Persona.aplicacion_id``); la búsqueda de
persona por email abarca todas las aplicaciones porque es una búsqueda de identidad.
"""
import asyncio
import calendar
import re
from datetime import date, datetime, timedelta
from decimal import Decimal

from beanie import PydanticObjectId
from bson import ObjectId
from pydantic import BaseModel, ConfigDict, Field
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.documents.base import ahora
from app.documents.capacidad import Capacidad
from app.documents.persona import Persona
from app.documents.vacacion import Vacacion, VacacionMes
from app.errors import Conflicto, EntradaInvalida
from app.services.metas_horas import festivos_globales, meta_rango
from app.services.vigencia import a_fecha_logica

MAX_DIAS_RANGO = 90
_MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]


class VacacionEntrada(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    id_solicitud: str = Field(min_length=1, description="ID de respuesta de Forms (idempotencia)")
    email: str = Field(min_length=1)
    fecha_inicio: date
    fecha_fin: date
    aprobador: str | None = None


class PersonaResumen(BaseModel):
    id: str
    nombre: str


class VacacionMesResultado(BaseModel):
    mes: str
    desde: date
    hasta: date
    dias_habiles: int
    horas_descontadas: float
    horas_antes: float
    horas_despues: float
    capacidad_id: str
    creada: bool


class VacacionResultado(BaseModel):
    id_solicitud: str
    persona: PersonaResumen
    aplicacion_id: str
    total_dias: int
    total_horas: float
    meses: list[VacacionMesResultado]
    duplicada: bool = False


def _medianoche(dia: date) -> datetime:
    return datetime(dia.year, dia.month, dia.day)


def _horas_texto(horas: float) -> str:
    texto = f"{horas:.2f}".rstrip("0").rstrip(".")
    return texto.replace(".", ",")


def _texto_fechas(desde: date, hasta: date) -> str:
    if desde == hasta:
        return f"{desde.day} {_MESES[desde.month - 1]}"
    return f"{desde.day}–{hasta.day} {_MESES[hasta.month - 1]}"


def _nota(desde: date, hasta: date, dias: int, horas: float, aprobador: str | None) -> str:
    plural = "día hábil" if dias == 1 else "días hábiles"
    nota = (
        f"Vacaciones {_texto_fechas(desde, hasta)} "
        f"({dias} {plural}, -{_horas_texto(horas)} h)"
    )
    if aprobador:
        nota += f" · aprobó {aprobador}"
    return nota


def _tramos_por_mes(inicio: date, fin: date) -> list[tuple[date, date, date, date]]:
    """``(desde, hasta, primer día del mes, último día del mes)`` por cada mes del rango."""
    tramos = []
    mes_dia = date(inicio.year, inicio.month, 1)
    while mes_dia <= fin:
        n_dias = calendar.monthrange(mes_dia.year, mes_dia.month)[1]
        ultimo = date(mes_dia.year, mes_dia.month, n_dias)
        tramos.append((max(inicio, mes_dia), min(fin, ultimo), mes_dia, ultimo))
        mes_dia = ultimo + timedelta(days=1)
    return tramos


def _a_resultado(v: Vacacion, persona: Persona, duplicada: bool) -> VacacionResultado:
    return VacacionResultado(
        id_solicitud=v.id_solicitud,
        persona=PersonaResumen(id=str(persona.id), nombre=persona.nombre),
        aplicacion_id=v.aplicacion_id,
        total_dias=v.total_dias,
        total_horas=float(v.total_horas),
        meses=[
            VacacionMesResultado(
                mes=m.mes,
                desde=a_fecha_logica(m.desde),
                hasta=a_fecha_logica(m.hasta),
                dias_habiles=m.dias_habiles,
                horas_descontadas=float(m.horas_descontadas),
                horas_antes=float(m.horas_antes),
                horas_despues=float(m.horas_despues),
                capacidad_id=m.capacidad_id,
                creada=m.creada,
            )
            for m in v.meses
        ],
        duplicada=duplicada,
    )


async def _resolver_persona(email: str) -> Persona:
    """Persona activa por email (sin distinguir mayúsculas), en cualquier aplicación."""
    personas = await Persona.find(
        {"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}, "activo": True}
    ).to_list()
    if not personas:
        raise EntradaInvalida(f"Persona no encontrada para el email {email}")
    if len(personas) > 1:
        raise EntradaInvalida(f"Email ambiguo: {len(personas)} personas activas con {email}")
    return personas[0]


async def _resultado_previo(datos: VacacionEntrada, email: str) -> VacacionResultado:
    """Reglas de idempotencia para un ``id_solicitud`` ya registrado."""
    previa = await Vacacion.find_one(Vacacion.id_solicitud == datos.id_solicitud)
    if previa is None:
        raise Conflicto("Solicitud en proceso o interrumpida; revisar manualmente")
    if (
        previa.email != email
        or a_fecha_logica(previa.fecha_inicio) != datos.fecha_inicio
        or a_fecha_logica(previa.fecha_fin) != datos.fecha_fin
    ):
        raise Conflicto("id_solicitud ya registrado con otros datos")
    if previa.estado != "aplicada":
        raise Conflicto("Solicitud en proceso o interrumpida; revisar manualmente")
    persona = await Persona.get(ObjectId(previa.persona_id))
    if persona is None:  # persona borrada tras aplicar: se responde con lo registrado
        persona = Persona(
            id=PydanticObjectId(previa.persona_id),
            aplicacion_id=previa.aplicacion_id,
            nombre="(persona eliminada)",
        )
    return _a_resultado(previa, persona, duplicada=True)


# Serializa el descuento por (aplicación, persona, mes) dentro del proceso: sin índice único
# en ``capacidades``, dos upserts concurrentes sobre una fila inexistente crearían dos filas.
_candados: dict[tuple[str, str, str], asyncio.Lock] = {}


async def _aplicar_mes(
    persona: Persona,
    mes: str,
    base_mes: float,
    horas: float,
    nota: str,
) -> tuple[str, float, float, bool]:
    """Descuenta ``horas`` en la fila del mes. ``(capacidad_id, antes, despues, creada)``."""
    clave = (persona.aplicacion_id, str(persona.id), mes)
    candado = _candados.setdefault(clave, asyncio.Lock())
    async with candado:
        return await _aplicar_mes_sin_candado(persona, mes, base_mes, horas, nota)


async def _aplicar_mes_sin_candado(
    persona: Persona,
    mes: str,
    base_mes: float,
    horas: float,
    nota: str,
) -> tuple[str, float, float, bool]:
    coleccion = Capacidad.get_pymongo_collection()
    filtro: dict = {
        "aplicacion_id": persona.aplicacion_id,
        "scope": "persona",
        "persona_id": str(persona.id),
        "mes": mes,
    }
    # Si hay duplicados históricos se apunta a la fila más reciente.
    reciente = await coleccion.find_one(filtro, {"_id": 1}, sort=[("creado_en", -1)])
    filtro_update = {"_id": reciente["_id"]} if reciente is not None else filtro
    nota_lit = {"$literal": nota}
    # Un único update (con upsert cuando no hay fila). ``$setOnInsert`` no existe en
    # pipeline: los campos de alta se resuelven con ``$ifNull``.
    previa = await coleccion.find_one_and_update(
        filtro_update,
        [
            {
                "$set": {
                    "horas_disponibles": {
                        "$max": [
                            0,
                            {"$subtract": [{"$ifNull": ["$horas_disponibles", base_mes]}, horas]},
                        ]
                    },
                    "notas": {
                        "$cond": [
                            {"$gt": [{"$strLenCP": {"$ifNull": ["$notas", ""]}}, 0]},
                            {"$concat": ["$notas", " | ", nota_lit]},
                            nota_lit,
                        ]
                    },
                    "scope": {"$ifNull": ["$scope", "persona"]},
                    "personas": {"$ifNull": ["$personas", 1]},
                    "squad_id": {"$ifNull": ["$squad_id", None]},
                    "creado_en": {"$ifNull": ["$creado_en", ahora()]},
                    "actualizado_en": ahora(),
                }
            }
        ],
        upsert=True,
        return_document=ReturnDocument.BEFORE,
    )
    if previa is not None:
        valor = previa.get("horas_disponibles")
        antes = base_mes if valor is None else float(valor)
        return str(previa["_id"]), antes, max(0.0, antes - horas), False
    creada = await coleccion.find_one(filtro, {"_id": 1}, sort=[("creado_en", -1)])
    assert creada is not None
    return str(creada["_id"]), base_mes, max(0.0, base_mes - horas), True


async def aplicar_vacaciones(datos: VacacionEntrada) -> tuple[VacacionResultado, bool]:
    """Aplica la vacación. Devuelve ``(resultado, creada)``; ``creada=False`` es reenvío."""
    inicio, fin = datos.fecha_inicio, datos.fecha_fin
    email = datos.email.strip().lower()
    if fin < inicio:
        raise EntradaInvalida("fecha_fin no puede ser anterior a fecha_inicio")
    if (fin - inicio).days + 1 > MAX_DIAS_RANGO:
        raise EntradaInvalida(f"El rango no puede superar {MAX_DIAS_RANGO} días")

    existente = await Vacacion.find_one(Vacacion.id_solicitud == datos.id_solicitud)
    if existente is not None:
        return await _resultado_previo(datos, email), False

    persona = await _resolver_persona(email)

    festivos: set[date] = set()
    for anio in range(inicio.year, fin.year + 1):
        del_anio = await festivos_globales(date(anio, 1, 1), date(anio, 12, 31))
        if not del_anio:
            raise EntradaInvalida(f"No hay festivos cargados para el año {anio}")
        festivos |= del_anio

    tramos = []
    for desde, hasta, primero, ultimo in _tramos_por_mes(inicio, fin):
        dias, horas = meta_rango(desde, hasta, festivos)
        if dias:
            _, base_mes = meta_rango(primero, ultimo, festivos)
            tramos.append((desde, hasta, dias, horas, base_mes))
    if not tramos:
        raise EntradaInvalida("El rango no contiene días hábiles")

    vacacion = Vacacion(
        aplicacion_id=persona.aplicacion_id,
        id_solicitud=datos.id_solicitud,
        estado="procesando",
        persona_id=str(persona.id),
        email=email,
        fecha_inicio=_medianoche(inicio),
        fecha_fin=_medianoche(fin),
        aprobador=datos.aprobador or None,
    )
    try:
        await vacacion.insert()
    except DuplicateKeyError:
        return await _resultado_previo(datos, email), False

    total_horas = 0.0
    for desde, hasta, dias, horas, base_mes in tramos:
        mes = f"{desde.year:04d}-{desde.month:02d}"
        nota = _nota(desde, hasta, dias, horas, vacacion.aprobador)
        cap_id, antes, despues, creada = await _aplicar_mes(persona, mes, base_mes, horas, nota)
        total_horas += horas
        # Se persiste cada tramo apenas se aplica: si el proceso se interrumpe, la
        # solicitud queda 'procesando' mostrando qué meses ya se descontaron.
        vacacion.meses.append(
            VacacionMes(
                mes=mes,
                desde=_medianoche(desde),
                hasta=_medianoche(hasta),
                dias_habiles=dias,
                horas_descontadas=Decimal(str(horas)),
                horas_antes=Decimal(str(antes)),
                horas_despues=Decimal(str(despues)),
                capacidad_id=cap_id,
                creada=creada,
            )
        )
        vacacion.total_dias += dias
        vacacion.total_horas = Decimal(str(total_horas))
        vacacion.marcar_actualizado()
        await vacacion.save()

    vacacion.estado = "aplicada"
    vacacion.marcar_actualizado()
    await vacacion.save()
    return _a_resultado(vacacion, persona, duplicada=False), True
