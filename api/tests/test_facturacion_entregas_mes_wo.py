# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Test de `GET /api/facturacion/entregas-mes-wo`.

`wo_facturadas` es global y la BD de pruebas se comparte, así que cada test usa un
año propio (lejano) y filtra la respuesta por ese año.
"""
from datetime import UTC, datetime
from decimal import Decimal

from app.documents.soporte_solicitud_fabrica import SoporteSolicitudFabrica
from app.documents.wo_facturada import WoFacturada
from tests.conftest import CONSOLIDADO, headers_con_token

URL = "/api/facturacion/entregas-mes-wo"


def _fact(anio, mes, oc, horas):
    return WoFacturada(
        oc_suin=oc,
        fecha_operacion=datetime(anio, mes, 10, tzinfo=UTC),
        horas_aprobadas=None if horas is None else Decimal(horas),
    ).insert()


def _sop(app, fila, wo, fecha, horas="", minutos=""):
    return SoporteSolicitudFabrica(
        aplicacion_id=app,
        fila_origen=fila,
        lider="L",
        squad="S",
        datos={
            "Work Order ID": wo,
            "Fecha_Fin_Real": fecha,
            "Horas_Reales": horas,
            "Minutos_Reales": minutos,
        },
    ).insert()


def _del_anio(resp, anio):
    return {f["mes"]: f for f in resp.json() if f["ano"] == anio}


async def test_facturadas_agrupa_por_mes(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    await _fact(2091, 3, "OC-1", "10.5")
    await _fact(2091, 3, "OC-1", "2")
    await _fact(2091, 3, "OC-2", None)
    await _fact(2091, 3, "", "1")
    await _fact(2091, 4, "OC-9", "4")
    await WoFacturada(oc_suin="OC-X", horas_aprobadas=Decimal("99")).insert()  # sin fecha
    _, token = await fabrica_usuario([app.codigo], permisos=["facturacion.ver"])
    resp = await cliente.get(URL, headers=headers_con_token(token, app.codigo))
    assert resp.status_code == 200
    meses = _del_anio(resp, 2091)
    assert set(meses) == {3, 4}
    assert meses[3]["cantidad_oc_suin"] == 2
    assert meses[3]["horas_aprobadas"] == 13.5
    assert meses[4]["cantidad_oc_suin"] == 1
    assert meses[3]["cantidad_wo"] == 0 and meses[3]["horas_reales"] == 0
    # Orden de más reciente a más antigua.
    claves = [(f["ano"], f["mes"]) for f in resp.json()]
    assert claves == sorted(claves, reverse=True)


async def test_soporte_filtra_por_aplicacion_y_une_meses(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    a = await fabrica_aplicacion()
    b = await fabrica_aplicacion()
    await _fact(2092, 5, "OC-5", "3")  # solo facturadas
    await _sop(a.codigo, 1, "WO-1", "2092-06-15", "2,5", "30")
    await _sop(a.codigo, 2, "WO-1", "2092-06-20", "100", "100")  # duplicada: no cuenta
    await _sop(a.codigo, 3, "WO-2", "16/06/2092 10:00:00", "1", "")
    await _sop(a.codigo, 4, "WO-3", "sin fecha", "50")  # fecha inválida
    await _sop(b.codigo, 1, "WO-B", "2092-06-01", "7", "7")  # otra aplicación
    _, token = await fabrica_usuario([a.codigo, b.codigo], permisos=["facturacion.ver"])

    resp = await cliente.get(URL, headers=headers_con_token(token, a.codigo))
    meses = _del_anio(resp, 2092)
    assert set(meses) == {5, 6}
    assert meses[6]["cantidad_wo"] == 2
    assert meses[6]["horas_reales"] == 3.5
    assert meses[6]["minutos_reales"] == 30
    assert meses[6]["cantidad_oc_suin"] == 0 and meses[6]["horas_aprobadas"] == 0
    assert meses[5]["cantidad_oc_suin"] == 1 and meses[5]["cantidad_wo"] == 0

    # Consolidado: suma las aplicaciones autorizadas.
    resp = await cliente.get(URL, headers=headers_con_token(token, CONSOLIDADO))
    assert resp.status_code == 200
    m6 = _del_anio(resp, 2092)[6]
    assert m6["cantidad_wo"] == 3
    assert m6["horas_reales"] == 10.5


async def test_sin_permiso_facturacion_ver_403(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["soporte.solicitudes_fabrica.ver"])
    resp = await cliente.get(URL, headers=headers_con_token(token, app.codigo))
    assert resp.status_code == 403
