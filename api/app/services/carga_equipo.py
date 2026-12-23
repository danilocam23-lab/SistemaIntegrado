# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Carga del equipo por mes: prorrateo de asignaciones y de WO de soporte.

Mueve al backend el cálculo que antes hacía la pantalla /asignaciones. Una asignación
cuenta como ``activa`` si alguno de sus requerimientos está en ``ESTADO_REQ_ACTIVO``,
``sin_req`` si no tiene requerimientos y ``otros`` (informativa, no suma) en otro caso.
Las WO de soporte suman solo sus ``Horas_Aprobadas`` prorrateadas por días hábiles.
"""
import calendar
import re
import unicodedata
from datetime import date, datetime
from typing import Any

from beanie import PydanticObjectId
from bson.errors import InvalidId

from app.documents.asignacion import Asignacion, Proyecto
from app.documents.capacidad import Capacidad
from app.documents.enums import EstadoRequerimiento
from app.documents.persona import Persona
from app.documents.requerimiento import Requerimiento
from app.documents.soporte_solicitud_fabrica import SoporteSolicitudFabrica
from app.middleware.aplicacion import ContextoAplicacion
from app.repositories.personas_repository import filtro_personas_visibles
from app.services.metas_horas import festivos_en_rango, meta_rango
from app.services.soporte_solicitudes_fabrica_service import (
    REGEX_ESTADO_WO_CERRADO,
    estado_wo_cerrado,
    parsear_fecha_wo,
)
from app.services.vigencia import a_fecha_instante, a_fecha_logica, hoy_bogota

# Único lugar del backend que define qué requerimientos cuentan como carga activa.
ESTADO_REQ_ACTIVO = EstadoRequerimiento.ESTIMACION_APROBADA_ENTREGA_PENDIENTE.value

_RE_MES = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def es_estado_activo(estado: str | None) -> bool:
    """¿El estado del requerimiento es el que cuenta como carga activa?"""
    return (estado or "").strip().upper() == ESTADO_REQ_ACTIVO


def normalizar_nombre(valor: str | None) -> str:
    """NFD sin diacríticos, espacios colapsados, trim y minúsculas."""
    base = unicodedata.normalize("NFD", valor or "")
    sin_tildes = "".join(c for c in base if not unicodedata.combining(c))
    return " ".join(sin_tildes.split()).lower()


def _oid(valor: str | None) -> PydanticObjectId | None:
    try:
        return PydanticObjectId(valor) if valor else None
    except (InvalidId, TypeError):
        return None


async def estados_requerimientos(ctx: ContextoAplicacion, req_ids: set[str]) -> dict[str, str]:
    """``{id de requerimiento: estado}`` en una sola consulta acotada a la aplicación."""
    oids = [o for o in (_oid(r) for r in req_ids) if o is not None]
    if not oids:
        return {}
    cursor = Requerimiento.get_pymongo_collection().find(
        {**ctx.filtro(), "_id": {"$in": oids}}, {"estado": 1}
    )
    return {str(d["_id"]): d.get("estado") or "" async for d in cursor}


def ids_requerimientos(proyectos: list[Proyecto]) -> list[str]:
    return [p.requerimiento_id for p in proyectos if p.requerimiento_id]


def tipo_asignacion(proyectos: list[Proyecto], estados: dict[str, str]) -> str:
    """``'activa'`` | ``'sin_req'`` | ``'otros'``."""
    ids = ids_requerimientos(proyectos)
    if not ids:
        return "sin_req"
    if any(es_estado_activo(estados.get(i)) for i in ids):
        return "activa"
    return "otros"


def _r2(valor: float) -> float:
    return round(valor + 0.0, 2)


def _nivel(pct: float) -> str:
    if pct > 100:
        return "sobrecarga"
    if pct >= 90:
        return "alta"
    if pct >= 70:
        return "normal"
    return "holgura"


def parsear_horas(valor: object) -> float | None:
    """Número de un campo de texto (coma o punto decimal); ``None`` si vacío o inválido.

    Si trae coma y punto, el punto es separador de miles y la coma el decimal
    ("1.500,5" = 1500,5). Con un solo separador este se toma como decimal: "1,5" y "1.5"
    valen 1,5, y por tanto "1.500" = 1,5 (no 1500). Es la convención de los textos de
    la WO de soporte; los miles solo se reconocen cuando aparece también la coma."""
    texto = str(valor or "").strip()
    if not texto:
        return None
    if "," in texto and "." in texto:
        texto = texto.replace(".", "").replace(",", ".")
    else:
        texto = texto.replace(",", ".")
    try:
        return float(texto)
    except ValueError:
        return None


def minutos_aprobados(datos: dict) -> float:
    """Minutos aprobados de la WO: ``Horas_Aprobadas`` * 60 + ``Minutos_Aprobados`` (el resto)."""
    horas = parsear_horas(datos.get("Horas_Aprobadas")) or 0.0
    minutos = parsear_horas(datos.get("Minutos_Aprobados")) or 0.0
    return horas * 60 + minutos


def horas_wo_en_mes(
    horas: float, ini: date, fin: date, primero: date, ultimo: date, festivos: set[date]
) -> float:
    """Horas de una WO que caen en ``[primero, ultimo]``, prorrateadas por horas hábiles."""
    desde = max(ini, primero)
    hasta = min(fin, ultimo)
    if desde > hasta:
        return 0.0
    _, total = meta_rango(ini, fin, festivos)
    if total == 0:
        return horas if primero <= fin <= ultimo else 0.0
    _, en_mes = meta_rango(desde, hasta, festivos)
    return horas * en_mes / total


def _efecto_desactivacion(p: Persona) -> date | None:
    """Fecha efectiva de desactivación de una persona inactiva; ``None`` si activa o sin fecha."""
    if p.activo:
        return None
    if p.fecha_efecto_desactivacion is not None:
        return a_fecha_logica(p.fecha_efecto_desactivacion)
    if p.fecha_desactivacion is not None:
        return a_fecha_instante(p.fecha_desactivacion)
    return None


def _capacidad_mas_reciente(filas: list[dict]) -> dict:
    return max(filas, key=lambda f: (f.get("actualizado_en") or datetime.min, str(f["_id"])))


async def calcular_carga(ctx: ContextoAplicacion, mes: str) -> dict[str, Any]:
    """Carga de cada persona visible (y de quien tenga asignaciones) en ``mes`` (YYYY-MM).

    ``mes`` debe estar validado por quien llama."""
    anio, num = int(mes[:4]), int(mes[5:7])
    primero = date(anio, num, 1)
    ultimo = date(anio, num, calendar.monthrange(anio, num)[1])
    hoy = hoy_bogota()

    # --- Consultas en bloque -------------------------------------------------
    asignaciones = await Asignacion.find(ctx.filtro()).to_list()
    req_ids = {r for a in asignaciones for r in ids_requerimientos(a.proyectos)}
    estados = await estados_requerimientos(ctx, req_ids)

    # Activas, más las inactivas con alguna fecha de desactivación (se afinan abajo por mes).
    personas = await Persona.find({
        "$and": [
            filtro_personas_visibles(ctx),
            {"$or": [
                {"activo": True},
                {"activo": False, "fecha_efecto_desactivacion": {"$ne": None}},
                {"activo": False, "fecha_desactivacion": {"$ne": None}},
            ]},
        ]
    }).to_list()
    por_id: dict[str, Persona] = {}
    for p in personas:
        if p.activo or (_efecto_desactivacion(p) or date.min) >= primero:
            por_id[str(p.id)] = p
    faltan = {a.persona_id for a in asignaciones} - por_id.keys()
    extra_oids = [o for o in (_oid(i) for i in faltan) if o is not None]
    if extra_oids:
        for p in await Persona.find({"_id": {"$in": extra_oids}}).to_list():
            por_id[str(p.id)] = p

    cap_cursor = Capacidad.get_pymongo_collection().find(
        {
            "scope": "persona",
            "mes": mes,
            "persona_id": {"$in": list(por_id)},
            "aplicacion_id": {"$in": sorted({p.aplicacion_id for p in por_id.values()})},
        },
        {"persona_id": 1, "aplicacion_id": 1, "horas_disponibles": 1, "actualizado_en": 1},
    )
    caps: dict[tuple[str, str], list[dict]] = {}
    async for c in cap_cursor:
        caps.setdefault((c["persona_id"], c["aplicacion_id"]), []).append(c)

    consulta_wo = ctx.filtro()
    consulta_wo["datos.Assigned To"] = {"$nin": [None, ""]}
    consulta_wo["datos.Status WO"] = {"$not": REGEX_ESTADO_WO_CERRADO}
    campos = (
        "Assigned To", "Status WO", "Work Order ID", "Horas_Aprobadas", "Horas_Estimadas",
        "Horas_Reales", "Fecha_Programada_Inicio", "Fecha_Programada_Fin",
    )
    wos = [
        r
        async for r in SoporteSolicitudFabrica.get_pymongo_collection().find(
            consulta_wo, {f"datos.{c}": 1 for c in campos}
        )
    ]

    # --- Festivos: una consulta para el mes y todos los rangos de WO ---------
    wo_rangos: list[tuple[date, date] | None] = []
    for r in wos:
        d = r.get("datos") or {}
        ini = parsear_fecha_wo(d.get("Fecha_Programada_Inicio"))
        fin = parsear_fecha_wo(d.get("Fecha_Programada_Fin"))
        wo_rangos.append((ini, fin) if ini and fin and ini <= fin else None)
    validos = [x for x in wo_rangos if x]
    f_desde = min([primero, *(x[0] for x in validos)])
    f_hasta = max([ultimo, *(x[1] for x in validos)])
    # Globales + los de las aplicaciones del contexto, en una sola consulta por rango.
    festivos = await festivos_en_rango(ctx, f_desde, f_hasta)

    dias_mes, base_mes = meta_rango(primero, ultimo, festivos)

    # --- Asignaciones por persona --------------------------------------------
    asig_de: dict[str, list[Asignacion]] = {}
    for a in asignaciones:
        asig_de.setdefault(a.persona_id, []).append(a)

    # --- WO por persona (nombre normalizado) ----------------------------------
    por_nombre: dict[str, str] = {}
    for pid, p in por_id.items():
        if p.activo:
            por_nombre.setdefault(normalizar_nombre(p.nombre), pid)
    for pid, p in por_id.items():
        por_nombre.setdefault(normalizar_nombre(p.nombre), pid)
    wo_de: dict[str, list[dict]] = {}
    wo_sin_persona = 0
    for r, rango in zip(wos, wo_rangos, strict=True):
        d = r.get("datos") or {}
        if estado_wo_cerrado(d.get("Status WO")):
            continue
        pid_wo = por_nombre.get(normalizar_nombre(d.get("Assigned To")))
        if pid_wo is None:
            wo_sin_persona += 1
            continue
        ha = parsear_horas(d.get("Horas_Aprobadas"))
        fin_wo = parsear_fecha_wo(d.get("Fecha_Programada_Fin"))
        vencida = fin_wo is not None and fin_wo < hoy
        cuenta = bool(ha and ha > 0 and not vencida and rango)
        horas_mes = 0.0
        if cuenta and rango and ha:
            horas_mes = horas_wo_en_mes(ha, rango[0], rango[1], primero, ultimo, festivos)
        ini_wo = parsear_fecha_wo(d.get("Fecha_Programada_Inicio"))
        wo_de.setdefault(pid_wo, []).append({
            "id": str(r["_id"]),
            "wo_id": d.get("Work Order ID") or "",
            "status": d.get("Status WO") or "",
            "horas_aprobadas": ha,
            "horas_estimadas": parsear_horas(d.get("Horas_Estimadas")),
            "horas_reales": parsear_horas(d.get("Horas_Reales")),
            "fecha_programada_inicio": ini_wo.isoformat() if ini_wo else None,
            "fecha_programada_fin": fin_wo.isoformat() if fin_wo else None,
            "vencida": vencida,
            "dias_vencida": (hoy - fin_wo).days if vencida and fin_wo else 0,
            "cuenta": cuenta,
            "horas_mes": _r2(horas_mes),
        })

    # --- Armado por persona ----------------------------------------------------
    salida: list[dict] = []
    def horas_meta_hasta(corte: date) -> float:
        """Horas meta hábiles de primero..``corte`` (incluido); capacidad uniforme."""
        if corte < primero or not base_mes:
            return 0.0
        if corte >= ultimo:
            return float(base_mes)
        _, base_corte = meta_rango(primero, corte, festivos)
        return float(base_corte)

    horas_a_hoy = horas_meta_hasta(hoy)

    for pid, p in por_id.items():
        efecto = _efecto_desactivacion(p)
        desvinculada = efecto if efecto and primero <= efecto <= ultimo else None
        capacidad_a_hoy = horas_meta_hasta(min(hoy, desvinculada)) if desvinculada else horas_a_hoy
        fila_cap = caps.get((pid, p.aplicacion_id))
        if fila_cap:
            capacidad = float(_capacidad_mas_reciente(fila_cap).get("horas_disponibles") or 0)
            por_defecto = False
        else:
            capacidad, por_defecto = base_mes, True

        h_req = h_sin = h_otros = 0.0
        lista_asig: list[dict] = []
        for a in asig_de.get(pid, []):
            tipo = tipo_asignacion(a.proyectos, estados)
            ini = a_fecha_logica(a.fecha_inicio) if a.fecha_inicio else None
            vigente = ini is None or ini <= ultimo
            horas = 0.0
            dias_vig = 0
            if vigente:
                desde = max(ini, primero) if ini else primero
                dias_vig, base_vig = meta_rango(desde, ultimo, festivos)
                factor = base_vig / base_mes if base_mes else 0.0
                horas = capacidad * (a.total_porcentaje or 0) / 100 * factor
            promedio = horas / dias_vig if dias_vig else 0.0
            if tipo == "activa":
                h_req += horas
            elif tipo == "sin_req":
                h_sin += horas
            else:
                h_otros += horas
            lista_asig.append({
                "id": str(a.id),
                "requerimiento_id": next(iter(ids_requerimientos(a.proyectos)), None),
                "total_porcentaje": a.total_porcentaje,
                "fecha_inicio": ini.isoformat() if ini else None,
                "tipo": tipo,
                "vigente": vigente,
                "dias_vigentes": dias_vig,
                "horas_mes": _r2(horas),
                "promedio_dia": _r2(promedio),
            })

        lista_wo = wo_de.get(pid, [])
        h_wo = sum(w["horas_mes"] for w in lista_wo if w["cuenta"])
        h_total = h_req + h_sin + h_wo

        def pct(h: float, cap: float = capacidad) -> float:
            return _r2(h / cap * 100) if cap else 0.0

        salida.append({
            "persona_id": pid,
            "nombre": p.nombre,
            "capacidad_horas": _r2(capacidad),
            "capacidad_horas_a_hoy": _r2(capacidad_a_hoy),
            "capacidad_base_mes": _r2(float(base_mes)),
            "desvinculada_el": desvinculada.isoformat() if desvinculada else None,
            "capacidad_por_defecto": por_defecto,
            "horas_req": _r2(h_req),
            "horas_sin_req": _r2(h_sin),
            "horas_wo": _r2(h_wo),
            "horas_otros": _r2(h_otros),
            "horas_total": _r2(h_total),
            "pct_req": pct(h_req),
            "pct_sin_req": pct(h_sin),
            "pct_wo": pct(h_wo),
            "pct_total": pct(h_total),
            "nivel": _nivel(pct(h_total)),
            "asignaciones": lista_asig,
            "wo": lista_wo,
            "wo_vencidas": sum(1 for w in lista_wo if w["vencida"]),
        })

    salida.sort(key=lambda f: normalizar_nombre(f["nombre"]))
    return {
        "mes": mes,
        "dias_habiles_mes": dias_mes,
        "base_mes": _r2(base_mes),
        "personas": salida,
        "wo_sin_persona": wo_sin_persona,
    }


def mes_valido(mes: str) -> bool:
    """``YYYY-MM`` con año entre 1900 y 2100 (fuera de rango daría 500 o cálculos absurdos)."""
    if not _RE_MES.match(mes or ""):
        return False
    return 1900 <= int(mes[:4]) <= 2100

