# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Tests de ``POST /api/integracion/vacaciones`` (ADR-0014).

Los festivos son globales (``aplicacion_id='global'``) y la BD de pruebas se comparte entre
tests, así que se siembran solo fechas reales de 2026/2027 y de forma idempotente.
"""
import asyncio
import uuid
from datetime import datetime

import pytest

from app.config import get_settings
from app.documents.capacidad import Capacidad
from app.documents.festivo import Festivo
from app.documents.persona import Persona
from app.documents.vacacion import Vacacion

URL = "/api/integracion/vacaciones"
H = {"X-API-Key": "clave-test-vacaciones"}
FESTIVOS = [(2026, 12, 8), (2026, 12, 25), (2027, 1, 1), (2027, 1, 11)]


@pytest.fixture(autouse=True)
async def _festivos():
    for a, m, d in FESTIVOS:
        fecha = datetime(a, m, d)
        if not await Festivo.find_one({"aplicacion_id": "global", "fecha": fecha}):
            await Festivo(aplicacion_id="global", fecha=fecha, descripcion="test").insert()


async def _persona(fabrica_aplicacion, email=None, **extra):
    app = await fabrica_aplicacion()
    email = email or f"{uuid.uuid4().hex[:8]}@vac.test"
    persona = await Persona(aplicacion_id=app.codigo, nombre="Ana", email=email, **extra).insert()
    return app, persona, email


def _cuerpo(email, inicio="2026-12-14", fin="2026-12-18", **extra):
    return {
        "id_solicitud": uuid.uuid4().hex,
        "email": email,
        "fecha_inicio": inicio,
        "fecha_fin": fin,
        **extra,
    }


async def test_401_con_clave_incorrecta(cliente):
    resp = await cliente.post(URL, json=_cuerpo("a@b.c"), headers={"X-API-Key": "mala"})
    assert resp.status_code == 401
    ajena = {"X-API-Key": "clave-test-entregas"}
    otra = await cliente.post(URL, json=_cuerpo("a@b.c"), headers=ajena)
    assert otra.status_code == 401


async def test_persona_no_encontrada(cliente):
    resp = await cliente.post(URL, json=_cuerpo("nadie@no-existe.test"), headers=H)
    assert resp.status_code == 422
    assert "Persona no encontrada para el email nadie@no-existe.test" in resp.text


async def test_email_ambiguo(cliente, fabrica_aplicacion):
    _, _, email = await _persona(fabrica_aplicacion)
    otra = await fabrica_aplicacion()
    await Persona(aplicacion_id=otra.codigo, nombre="Bea", email=email.upper()).insert()
    resp = await cliente.post(URL, json=_cuerpo(email), headers=H)
    assert resp.status_code == 422
    assert f"Email ambiguo: 2 personas activas con {email}" in resp.text


async def test_persona_inactiva_no_cuenta(cliente, fabrica_aplicacion):
    _, _, email = await _persona(fabrica_aplicacion, activo=False)
    resp = await cliente.post(URL, json=_cuerpo(email), headers=H)
    assert resp.status_code == 422


async def test_fechas_invalidas(cliente, fabrica_aplicacion):
    _, _, email = await _persona(fabrica_aplicacion)
    inv = await cliente.post(URL, json=_cuerpo(email, "2026-12-18", "2026-12-14"), headers=H)
    largo = await cliente.post(URL, json=_cuerpo(email, "2026-10-01", "2027-01-31"), headers=H)
    vacio = await cliente.post(URL, json=_cuerpo(email, id_solicitud="  "), headers=H)
    assert inv.status_code == largo.status_code == vacio.status_code == 422


async def test_sin_festivos_del_anio(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    body = _cuerpo(email, "2030-03-04", "2030-03-08")
    resp = await cliente.post(URL, json=body, headers=H)
    assert resp.status_code == 422
    assert "No hay festivos cargados para el año 2030" in resp.text
    assert await Vacacion.find_one({"id_solicitud": body["id_solicitud"]}) is None
    assert await Capacidad.find({"aplicacion_id": app.codigo}).to_list() == []


async def test_mes_sin_fila_crea_base_menos_descuento(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    resp = await cliente.post(URL, json=_cuerpo(email, aprobador="Luis"), headers=H)
    assert resp.status_code == 201
    j = resp.json()
    assert j["duplicada"] is False and j["aplicacion_id"] == app.codigo
    assert j["total_dias"] == 5 and j["total_horas"] == 42
    assert j["persona"] == {"id": str(persona.id), "nombre": "Ana"}
    assert j["meses"][0]["horas_antes"] == 177 and j["meses"][0]["creada"] is True
    cap = await Capacidad.find_one({"aplicacion_id": app.codigo, "persona_id": str(persona.id)})
    assert cap is not None and cap.mes == "2026-12" and cap.horas_disponibles == 135
    assert cap.notas == "Vacaciones 14–18 dic (5 días hábiles, -42 h) · aprobó Luis"


async def test_mes_con_fila_resta_y_concatena_nota(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    cap = await Capacidad(
        aplicacion_id=app.codigo, persona_id=str(persona.id), mes="2026-12",
        horas_disponibles=100, notas="previa",
    ).insert()
    resp = await cliente.post(URL, json=_cuerpo(email, "2026-12-15", "2026-12-15"), headers=H)
    assert resp.status_code == 201
    cap = await Capacidad.get(cap.id)
    assert cap is not None and cap.horas_disponibles == 91.5
    assert cap.notas == "previa | Vacaciones 15 dic (1 día hábil, -8,5 h)"


async def test_fila_existente_no_baja_de_cero(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    cap = await Capacidad(
        aplicacion_id=app.codigo, persona_id=str(persona.id), mes="2026-12", horas_disponibles=10
    ).insert()
    await cliente.post(URL, json=_cuerpo(email), headers=H)
    cap = await Capacidad.get(cap.id)
    assert cap is not None and cap.horas_disponibles == 0


async def test_rango_cruza_dos_meses(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    # 28-dic-2026 (lun) a 08-ene-2027 (vie); 1-ene es festivo
    resp = await cliente.post(URL, json=_cuerpo(email, "2026-12-28", "2027-01-08"), headers=H)
    assert resp.status_code == 201
    meses = resp.json()["meses"]
    assert [m["mes"] for m in meses] == ["2026-12", "2027-01"]
    assert [m["dias_habiles"] for m in meses] == [4, 5]  # dic: 28-31; ene: 4-8 (1 festivo)
    caps = await Capacidad.find({"aplicacion_id": app.codigo}).to_list()
    assert sorted(c.mes for c in caps) == ["2026-12", "2027-01"]


async def test_reenvio_idempotente(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    body = _cuerpo(email)
    assert (await cliente.post(URL, json=body, headers=H)).status_code == 201
    resp = await cliente.post(URL, json=body, headers=H)
    assert resp.status_code == 200 and resp.json()["duplicada"] is True
    caps = await Capacidad.find({"aplicacion_id": app.codigo}).to_list()
    assert len(caps) == 1 and caps[0].horas_disponibles == 135


async def test_procesando_devuelve_409(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    body = _cuerpo(email)
    await Vacacion(
        aplicacion_id=app.codigo, id_solicitud=body["id_solicitud"], estado="procesando",
        persona_id=str(persona.id), email=email,
        fecha_inicio=datetime(2026, 12, 14), fecha_fin=datetime(2026, 12, 18),
    ).insert()
    resp = await cliente.post(URL, json=body, headers=H)
    assert resp.status_code == 409
    assert "Solicitud en proceso o interrumpida" in resp.text


async def test_503_sin_clave_configurada(cliente, monkeypatch):
    monkeypatch.setattr(get_settings(), "api_key_vacaciones", "")
    resp = await cliente.post(URL, json=_cuerpo("a@b.c"), headers=H)
    assert resp.status_code == 503


async def test_clave_no_ascii_da_401(cliente):
    resp = await cliente.post(URL, json=_cuerpo("a@b.c"), headers={"X-API-Key": "clavé-ñ".encode()})
    assert resp.status_code == 401


async def test_no_toca_capacidad_de_otra_aplicacion(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    otra = await fabrica_aplicacion()
    ajena = await Capacidad(
        aplicacion_id=otra.codigo, persona_id=str(persona.id), mes="2026-12", horas_disponibles=50
    ).insert()
    await cliente.post(URL, json=_cuerpo(email), headers=H)
    ajena = await Capacidad.get(ajena.id)
    assert ajena is not None and ajena.horas_disponibles == 50 and ajena.notas is None
    assert len(await Capacidad.find({"aplicacion_id": app.codigo}).to_list()) == 1


async def test_horas_null_usa_base_del_mes(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    cap = await Capacidad(
        aplicacion_id=app.codigo, persona_id=str(persona.id), mes="2026-12"
    ).insert()
    await Capacidad.get_pymongo_collection().update_one(
        {"_id": cap.id}, {"$set": {"horas_disponibles": None}}
    )
    resp = await cliente.post(URL, json=_cuerpo(email), headers=H)
    assert resp.status_code == 201
    assert resp.json()["meses"][0]["horas_antes"] == 177
    cap = await Capacidad.get(cap.id)
    assert cap is not None and cap.horas_disponibles == 135


@pytest.mark.parametrize("notas", [None, ""])
async def test_notas_vacias_no_dejan_separador(cliente, fabrica_aplicacion, notas):
    app, persona, email = await _persona(fabrica_aplicacion)
    cap = await Capacidad(
        aplicacion_id=app.codigo, persona_id=str(persona.id), mes="2026-12", notas=notas
    ).insert()
    await cliente.post(URL, json=_cuerpo(email, "2026-12-15", "2026-12-15"), headers=H)
    cap = await Capacidad.get(cap.id)
    assert cap is not None and cap.notas == "Vacaciones 15 dic (1 día hábil, -8,5 h)"


async def test_duplicados_historicos_descuenta_solo_la_mas_reciente(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    vieja = await Capacidad(
        aplicacion_id=app.codigo, persona_id=str(persona.id), mes="2026-12",
        horas_disponibles=100, creado_en=datetime(2026, 1, 1),
    ).insert()
    nueva = await Capacidad(
        aplicacion_id=app.codigo, persona_id=str(persona.id), mes="2026-12",
        horas_disponibles=100, creado_en=datetime(2026, 6, 1),
    ).insert()
    await cliente.post(URL, json=_cuerpo(email), headers=H)
    vieja = await Capacidad.get(vieja.id)
    nueva = await Capacidad.get(nueva.id)
    assert vieja is not None and vieja.horas_disponibles == 100
    assert nueva is not None and nueva.horas_disponibles == 58


async def test_reenvio_con_datos_distintos_409(cliente, fabrica_aplicacion):
    _, _, email = await _persona(fabrica_aplicacion)
    body = _cuerpo(email)
    assert (await cliente.post(URL, json=body, headers=H)).status_code == 201
    otro = {**body, "fecha_fin": "2026-12-17"}
    resp = await cliente.post(URL, json=otro, headers=H)
    assert resp.status_code == 409 and "otros datos" in resp.text
    mayus = {**body, "email": f"  {email.upper()} "}
    assert (await cliente.post(URL, json=mayus, headers=H)).status_code == 200


async def test_rango_solo_fin_de_semana_422(cliente, fabrica_aplicacion):
    _, _, email = await _persona(fabrica_aplicacion)
    body = _cuerpo(email, "2026-12-12", "2026-12-13")
    resp = await cliente.post(URL, json=body, headers=H)
    assert resp.status_code == 422 and "no contiene días hábiles" in resp.text
    assert await Vacacion.find_one({"id_solicitud": body["id_solicitud"]}) is None


async def test_fallo_a_mitad_deja_procesando_con_meses_parciales(
    cliente, fabrica_aplicacion, monkeypatch
):
    from app.services import vacaciones as svc

    app, persona, email = await _persona(fabrica_aplicacion)
    original = svc._aplicar_mes_sin_candado
    llamadas = 0

    async def _falla_en_el_segundo(*args, **kwargs):
        nonlocal llamadas
        llamadas += 1
        if llamadas == 2:
            raise RuntimeError("corte simulado")
        return await original(*args, **kwargs)

    monkeypatch.setattr(svc, "_aplicar_mes_sin_candado", _falla_en_el_segundo)
    body = _cuerpo(email, "2026-12-28", "2027-01-08")
    with pytest.raises(RuntimeError):
        await cliente.post(URL, json=body, headers=H)
    vac = await Vacacion.find_one({"id_solicitud": body["id_solicitud"]})
    assert vac is not None and vac.estado == "procesando"
    assert [m.mes for m in vac.meses] == ["2026-12"] and vac.total_dias == 4
    assert (await cliente.post(URL, json=body, headers=H)).status_code == 409


async def test_carrera_ids_distintos_misma_persona_mes_una_sola_fila(cliente, fabrica_aplicacion):
    app, persona, email = await _persona(fabrica_aplicacion)
    cuerpos = [_cuerpo(email, "2026-12-14", "2026-12-14") for _ in range(4)]
    resps = await asyncio.gather(*(cliente.post(URL, json=c, headers=H) for c in cuerpos))
    assert all(r.status_code == 201 for r in resps)
    filtro = {"aplicacion_id": app.codigo, "persona_id": str(persona.id)}
    caps = await Capacidad.find(filtro).to_list()
    assert len(caps) == 1 and caps[0].horas_disponibles == 177 - 4 * 8.5
