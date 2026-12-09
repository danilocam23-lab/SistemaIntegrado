# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Tests de ``GET /api/asignaciones/carga``: prorrateo mensual de asignaciones y WO."""
from datetime import date, datetime

import pytest

from app.documents.asignacion import Asignacion, Proyecto
from app.documents.capacidad import Capacidad
from app.documents.festivo import Festivo
from app.documents.persona import Persona
from app.documents.requerimiento import Requerimiento, Solicitud
from app.documents.soporte_solicitud_fabrica import SoporteSolicitudFabrica
from app.services.carga_equipo import ESTADO_REQ_ACTIVO, normalizar_nombre
from app.services.metas_horas import horas_dia, meta_rango
from tests.conftest import headers_con_token

MES = "2099-03"
PRIMERO, ULTIMO = date(2099, 3, 1), date(2099, 3, 31)
BASE = meta_rango(PRIMERO, ULTIMO, set())[1]
URL = "/api/asignaciones/carga"


async def _escenario(fabrica_aplicacion, fabrica_usuario, nombre="Ana"):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["asignaciones.ver"])
    persona = await Persona(aplicacion_id=app.codigo, nombre=nombre).insert()
    return app, headers_con_token(token, app.codigo), persona


async def _req(app, estado=ESTADO_REQ_ACTIVO, codigo="REQ-1"):
    return await Requerimiento(
        aplicacion_id=app.codigo, codigo_req=codigo,
        solicitud=Solicitud(codigo_sc="SC-" + codigo), estado=estado,
    ).insert()


async def _asig(app, persona, req, pct, desde=None):
    proyectos = [Proyecto(nombre="P", requerimiento_id=str(req.id))] if req else []
    return await Asignacion(
        aplicacion_id=app.codigo, persona_id=str(persona.id), categoria_id="c",
        total_porcentaje=pct, fecha_inicio=desde, proyectos=proyectos,
    ).insert()


async def _wo(app, assigned, aprobadas, ini, fin, status="Assigned"):
    return await SoporteSolicitudFabrica(
        aplicacion_id=app.codigo, fila_origen=1, lider="L", squad="S",
        datos={
            "Assigned To": assigned, "Status WO": status, "Work Order ID": "WO1",
            "Horas_Aprobadas": aprobadas, "Fecha_Programada_Inicio": ini,
            "Fecha_Programada_Fin": fin,
        },
    ).insert()


async def _persona(cliente, h, persona):
    resp = await cliente.get(URL, params={"mes": MES}, headers=h)
    assert resp.status_code == 200
    return next(p for p in resp.json()["personas"] if p["persona_id"] == str(persona.id))


async def test_mes_invalido_422(cliente, fabrica_aplicacion, fabrica_usuario):
    _, h, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    for mes in ("2099-13", "marzo", "2099-3", "0000-01", "1899-12", "2101-01"):
        assert (await cliente.get(URL, params={"mes": mes}, headers=h)).status_code == 422


async def test_sin_fecha_es_mes_completo_y_capacidad_por_defecto(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario)
    await _asig(app, persona, await _req(app), 50)
    p = await _persona(cliente, h, persona)
    assert p["capacidad_por_defecto"] is True
    assert p["capacidad_horas"] == round(BASE, 2)
    assert p["horas_req"] == round(BASE * 0.5, 2)
    assert p["pct_total"] == 50 and p["nivel"] == "holgura"


async def test_fecha_inicio_a_mitad_de_mes_prorratea(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario)
    await Capacidad(
        aplicacion_id=app.codigo, persona_id=str(persona.id), mes=MES, horas_disponibles=100
    ).insert()
    await _asig(app, persona, await _req(app), 100, desde=datetime(2099, 3, 16))
    p = await _persona(cliente, h, persona)
    dias, base_vig = meta_rango(date(2099, 3, 16), ULTIMO, set())
    esperado = round(100 * base_vig / BASE, 2)
    a = p["asignaciones"][0]
    assert a["horas_mes"] == esperado and p["horas_req"] == esperado
    assert a["dias_vigentes"] == dias and a["vigente"] is True
    assert a["promedio_dia"] == round(esperado / dias, 2)
    assert p["capacidad_por_defecto"] is False


async def test_fecha_inicio_futura_no_vigente(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario)
    await _asig(app, persona, await _req(app), 100, desde=datetime(2099, 4, 1))
    a = (await _persona(cliente, h, persona))["asignaciones"][0]
    assert a["vigente"] is False and a["horas_mes"] == 0


async def test_capacidad_en_app_duena_y_otros_no_cuenta(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario)
    otra = await fabrica_aplicacion()
    # Capacidad de otra app para la misma persona: se ignora; la de la app dueña manda.
    await Capacidad(
        aplicacion_id=otra.codigo, persona_id=str(persona.id), mes=MES, horas_disponibles=999
    ).insert()
    await Capacidad(
        aplicacion_id=app.codigo, persona_id=str(persona.id), mes=MES, horas_disponibles=100
    ).insert()
    await _asig(app, persona, await _req(app, "ABIERTO", "REQ-2"), 100)
    await _asig(app, persona, await _req(app, codigo="REQ-3"), 100)
    p = await _persona(cliente, h, persona)
    assert p["capacidad_horas"] == 100
    assert p["horas_otros"] == 100 and p["horas_req"] == 100 and p["horas_total"] == 100
    assert sorted(a["tipo"] for a in p["asignaciones"]) == ["activa", "otros"]


async def test_sin_req_suma(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario)
    await Capacidad(
        aplicacion_id=app.codigo, persona_id=str(persona.id), mes=MES, horas_disponibles=100
    ).insert()
    await _asig(app, persona, None, 30)
    p = await _persona(cliente, h, persona)
    assert p["horas_sin_req"] == 30 and p["horas_total"] == 30


async def test_wo_aprobada_cruza_meses(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario)
    await _wo(app, "Ana", "40,5", "2099-02-23", "2099-03-06")
    p = await _persona(cliente, h, persona)
    _, total = meta_rango(date(2099, 2, 23), date(2099, 3, 6), set())
    _, en_mes = meta_rango(PRIMERO, date(2099, 3, 6), set())
    w = p["wo"][0]
    assert w["cuenta"] is True and w["horas_aprobadas"] == 40.5
    assert w["horas_mes"] == round(40.5 * en_mes / total, 2)
    assert p["horas_wo"] == w["horas_mes"] and p["horas_total"] == w["horas_mes"]


async def test_wo_vencida_no_suma(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario)
    await _wo(app, "Ana", "10", "2020-03-02", "2020-03-20")
    p = await _persona(cliente, h, persona)
    w = p["wo"][0]
    assert w["vencida"] is True and w["cuenta"] is False and w["dias_vencida"] > 0
    assert p["horas_wo"] == 0 and p["wo_vencidas"] == 1


async def test_wo_sin_aprobadas_no_suma(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario)
    await _wo(app, "Ana", "", "2099-03-02", "2099-03-20")
    p = await _persona(cliente, h, persona)
    assert p["wo"][0]["horas_aprobadas"] is None and p["wo"][0]["cuenta"] is False
    assert p["horas_wo"] == 0


async def test_wo_empareja_con_tildes_y_espacios(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario, "José  Pérez")
    await _wo(app, " jose perez ", "8", "2099-03-02", "2099-03-20")
    await _wo(app, "Nadie Conocido", "8", "2099-03-02", "2099-03-20")
    resp = await cliente.get(URL, params={"mes": MES}, headers=h)
    assert resp.json()["wo_sin_persona"] == 1
    assert len((await _persona(cliente, h, persona))["wo"]) == 1


async def test_mes_0000_422(cliente, fabrica_aplicacion, fabrica_usuario):
    _, h, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    resp = await cliente.get(URL, params={"mes": "0000-01"}, headers=h)
    assert resp.status_code == 422


async def test_festivo_de_app_excluido_de_base_mes(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario)
    otra = await fabrica_aplicacion()
    dia = date(2099, 3, 4)  # día hábil
    otro_dia = date(2099, 3, 5)
    assert horas_dia(dia) and horas_dia(otro_dia)
    await Festivo(aplicacion_id=app.codigo, fecha=datetime(2099, 3, 4)).insert()
    await Festivo(aplicacion_id="global", fecha=datetime(2099, 3, 5)).insert()
    # Festivo de OTRA aplicación: no debe contar.
    await Festivo(aplicacion_id=otra.codigo, fecha=datetime(2099, 3, 6)).insert()
    resp = await cliente.get(URL, params={"mes": MES}, headers=h)
    esperado = round(BASE - horas_dia(dia) - horas_dia(otro_dia), 2)
    assert resp.json()["base_mes"] == esperado
    p = await _persona(cliente, h, persona)
    assert p["capacidad_horas"] == esperado


async def test_wo_de_otra_aplicacion_no_cuenta(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona = await _escenario(fabrica_aplicacion, fabrica_usuario)
    otra = await fabrica_aplicacion()
    await _wo(otra, "Ana", "40", "2099-03-02", "2099-03-20")
    resp = await cliente.get(URL, params={"mes": MES}, headers=h)
    assert resp.json()["wo_sin_persona"] == 0
    p = await _persona(cliente, h, persona)
    assert p["wo"] == [] and p["horas_wo"] == 0


def test_normalizar_nombre():
    assert normalizar_nombre("  JOSÉ   Pérez ") == "jose perez"


@pytest.mark.parametrize("ruta", ["/carga"])
async def test_requiere_permiso(cliente, fabrica_aplicacion, fabrica_usuario, ruta):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=[])
    h = headers_con_token(token, app.codigo)
    resp = await cliente.get("/api/asignaciones" + ruta, params={"mes": MES}, headers=h)
    assert resp.status_code == 403
