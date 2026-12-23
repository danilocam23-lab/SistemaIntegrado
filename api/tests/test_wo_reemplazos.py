# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Tests de `/api/soporte/wo-reemplazos` (WO de reemplazo o con inconsistencias)."""
from app.documents.soporte_solicitud_fabrica import SoporteSolicitudFabrica
from app.documents.wo_reemplazo import WoReemplazo
from app.security.rbac import PERM_CONSOLIDADO_VER
from tests.conftest import CONSOLIDADO, headers_con_token

URL = "/api/soporte/wo-reemplazos"
_VER = "soporte.wo_reemplazos.ver"
_EDITAR = "soporte.wo_reemplazos.editar"


def _sop(app, fila, wo, fecha="2090-05-04T10:00:00", horas="", minutos=""):
    return SoporteSolicitudFabrica(
        aplicacion_id=app,
        fila_origen=fila,
        lider="L",
        squad="S1",
        datos={
            "Work Order ID": wo,
            "End Assignment Task 30": fecha,
            "Horas_Aprobadas": horas,
            "Minutos_Aprobados": minutos,
            "Assigned To": "Ana",
            "Status WO": "Closed",
            "Summary": "Resumen",
        },
    ).insert()


async def _contexto(fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=[_VER, _EDITAR])
    return app, headers_con_token(token, app.codigo)


async def test_buscar_deduplica_y_calcula_horas(cliente, fabrica_usuario, fabrica_aplicacion):
    app, h = await _contexto(fabrica_usuario, fabrica_aplicacion)
    await _sop(app.codigo, 1, "WO-ABC-1", horas="8", minutos="30")
    await _sop(app.codigo, 2, "WO-ABC-1", horas="1", minutos="")  # otra tarea de la misma WO
    await _sop(app.codigo, 3, "WO-XYZ-2", horas="2,5")
    await WoReemplazo(
        aplicacion_id=app.codigo, work_order_id="WO-XYZ-2", horas_aprobadas=2
    ).insert()

    r = await cliente.get(f"{URL}/buscar-wo", params={"wo": "wo-"}, headers=h)
    assert r.status_code == 200
    por_wo = {x["work_order_id"]: x for x in r.json()}
    assert set(por_wo) == {"WO-ABC-1", "WO-XYZ-2"}
    assert por_wo["WO-ABC-1"]["horas_aprobadas"] == 8.5
    assert por_wo["WO-ABC-1"]["end_assignment_task_30"] == "2090-05-04T10:00:00"
    assert por_wo["WO-ABC-1"]["assigned_to"] == "Ana"
    assert por_wo["WO-ABC-1"]["ya_registrada"] is False
    assert por_wo["WO-XYZ-2"]["horas_aprobadas"] == 2.5
    assert por_wo["WO-XYZ-2"]["ya_registrada"] is True


async def test_buscar_minimo_tres_caracteres(cliente, fabrica_usuario, fabrica_aplicacion):
    _, h = await _contexto(fabrica_usuario, fabrica_aplicacion)
    r = await cliente.get(f"{URL}/buscar-wo", params={"wo": "WO"}, headers=h)
    assert r.status_code == 422


async def test_buscar_escapa_regex_y_limita(cliente, fabrica_usuario, fabrica_aplicacion):
    app, h = await _contexto(fabrica_usuario, fabrica_aplicacion)
    for i in range(25):
        await _sop(app.codigo, i, f"LIM-{i:03d}")
    await _sop(app.codigo, 99, "ZZZ")
    r = await cliente.get(f"{URL}/buscar-wo", params={"wo": "LIM-"}, headers=h)
    assert len(r.json()) == 20
    r = await cliente.get(f"{URL}/buscar-wo", params={"wo": ".*."}, headers=h)
    assert r.json() == []


async def test_crear_201_409_404(cliente, fabrica_usuario, fabrica_aplicacion):
    app, h = await _contexto(fabrica_usuario, fabrica_aplicacion)
    await _sop(app.codigo, 1, "WO-C-1", horas="3", minutos="15")

    r = await cliente.post(URL, json={"work_order_id": "WO-C-1", "observacion": " dup "}, headers=h)
    assert r.status_code == 201
    item = r.json()
    assert item["horas_aprobadas"] == 3.25
    assert item["end_assignment_task_30"] == "2090-05-04T10:00:00"
    assert item["observacion"] == "dup"
    assert {"id", "creado_en", "actualizado_en"} <= set(item)

    r = await cliente.post(URL, json={"work_order_id": "WO-C-1"}, headers=h)
    assert r.status_code == 409
    r = await cliente.post(URL, json={"work_order_id": "NO-EXISTE"}, headers=h)
    assert r.status_code == 404

    r = await cliente.get(URL, headers=h)
    assert [x["work_order_id"] for x in r.json()] == ["WO-C-1"]


async def test_patch_y_delete(cliente, fabrica_usuario, fabrica_aplicacion):
    app, h = await _contexto(fabrica_usuario, fabrica_aplicacion)
    fila = await _sop(app.codigo, 1, "WO-P-1", horas="1")
    item = (await cliente.post(URL, json={"work_order_id": "WO-P-1"}, headers=h)).json()
    assert item["horas_aprobadas"] == 1.0

    r = await cliente.patch(f"{URL}/{item['id']}", json={"observacion": "nota"}, headers=h)
    assert r.status_code == 200 and r.json()["observacion"] == "nota"
    assert r.json()["horas_aprobadas"] == 1.0

    fila.datos["Horas_Aprobadas"] = "4"
    fila.datos["End Assignment Task 30"] = "2090-06-01T00:00:00"
    await fila.save()
    r = await cliente.patch(f"{URL}/{item['id']}", json={"refrescar": True}, headers=h)
    assert r.json()["horas_aprobadas"] == 4.0
    assert r.json()["end_assignment_task_30"] == "2090-06-01T00:00:00"
    assert r.json()["observacion"] == "nota"

    r = await cliente.patch(f"{URL}/no-es-id", json={"observacion": "x"}, headers=h)
    assert r.status_code == 404

    r = await cliente.delete(f"{URL}/{item['id']}", headers=h)
    assert r.status_code == 204
    assert (await cliente.get(URL, headers=h)).json() == []
    r = await cliente.delete(f"{URL}/{item['id']}", headers=h)
    assert r.status_code == 404


async def test_aislamiento_por_tenant(cliente, fabrica_usuario, fabrica_aplicacion):
    app_a, ha = await _contexto(fabrica_usuario, fabrica_aplicacion)
    app_b, hb = await _contexto(fabrica_usuario, fabrica_aplicacion)
    await _sop(app_a.codigo, 1, "WO-T-1", horas="1")
    await _sop(app_b.codigo, 1, "WO-T-1", horas="9")
    item = (await cliente.post(URL, json={"work_order_id": "WO-T-1"}, headers=ha)).json()

    assert (await cliente.get(URL, headers=hb)).json() == []
    r = await cliente.get(f"{URL}/buscar-wo", params={"wo": "WO-T"}, headers=hb)
    assert r.json()[0]["horas_aprobadas"] == 9.0 and r.json()[0]["ya_registrada"] is False
    assert (await cliente.patch(f"{URL}/{item['id']}", json={"observacion": "x"}, headers=hb)
            ).status_code == 404
    assert (await cliente.delete(f"{URL}/{item['id']}", headers=hb)).status_code == 404
    # La misma WO se puede registrar en otra aplicación.
    r = await cliente.post(URL, json={"work_order_id": "WO-T-1"}, headers=hb)
    assert r.status_code == 201 and r.json()["horas_aprobadas"] == 9.0


async def test_consolidado_solo_lectura_y_permisos(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=[_VER])
    h = headers_con_token(token, app.codigo)
    r = await cliente.post(URL, json={"work_order_id": "WO-X-1"}, headers=h)
    assert r.status_code == 403

    permisos = [_VER, _EDITAR, PERM_CONSOLIDADO_VER]
    _, token = await fabrica_usuario([app.codigo], permisos=permisos, rol="admin_app")
    hc = headers_con_token(token, CONSOLIDADO)
    assert (await cliente.get(URL, headers=hc)).status_code == 200
    r = await cliente.post(URL, json={"work_order_id": "WO-X-1"}, headers=hc)
    assert r.status_code == 409  # el consolidado es de solo lectura
