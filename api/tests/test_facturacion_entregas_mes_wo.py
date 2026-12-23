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


def _fact(anio, mes, oc, horas, aplicacion=None):
    return WoFacturada(
        aplicacion=aplicacion,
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
            "End Assignment Task 30": fecha,
            "Horas_Aprobadas": horas,
            "Minutos_Aprobados": minutos,
        },
    ).insert()


def _del_anio(resp, anio):
    return {f["mes"]: f for f in resp.json() if f["ano"] == anio}


async def test_facturadas_agrupa_por_mes(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    ap = app.codigo
    await _fact(2091, 3, "OC-1", "10.5", ap)
    await _fact(2091, 3, "OC-1", "2", ap)
    await _fact(2091, 3, "OC-2", None, ap)
    await _fact(2091, 3, "", "1", ap)
    await _fact(2091, 4, "OC-9", "4", ap)
    await WoFacturada(oc_suin="OC-X", horas_aprobadas=Decimal("99")).insert()  # sin fecha
    _, token = await fabrica_usuario([app.codigo], permisos=["facturacion.valores_proyecto.ver"])
    resp = await cliente.get(URL, headers=headers_con_token(token, app.codigo))
    assert resp.status_code == 200
    meses = _del_anio(resp, 2091)
    assert set(meses) == {3, 4}
    assert meses[3]["cantidad_oc_suin"] == 2
    assert meses[3]["horas_aprobadas"] == 13.5
    assert meses[4]["cantidad_oc_suin"] == 1
    assert meses[3]["cantidad_wo"] == 0 and meses[3]["horas_aprobadas_wo"] == 0
    # Orden de más reciente a más antigua.
    claves = [(f["ano"], f["mes"]) for f in resp.json()]
    assert claves == sorted(claves, reverse=True)


async def test_soporte_filtra_por_aplicacion_y_une_meses(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    a = await fabrica_aplicacion()
    b = await fabrica_aplicacion()
    await _fact(2092, 5, "OC-5", "3", a.codigo)  # solo facturadas
    await _sop(a.codigo, 1, "WO-1", "2092-06-15", "2,5", "30")
    await _sop(a.codigo, 2, "WO-1", "2092-06-20", "100", "100")  # duplicada: no cuenta
    await _sop(a.codigo, 3, "WO-2", "16/06/2092 10:00:00", "1", "")
    await _sop(a.codigo, 4, "WO-3", "sin fecha", "50")  # fecha inválida
    await _sop(b.codigo, 1, "WO-B", "2092-06-01", "7", "7")  # otra aplicación
    _, token = await fabrica_usuario(
        [a.codigo, b.codigo], permisos=["facturacion.valores_proyecto.ver"]
    )

    resp = await cliente.get(URL, headers=headers_con_token(token, a.codigo))
    meses = _del_anio(resp, 2092)
    assert set(meses) == {5, 6}
    assert meses[6]["cantidad_wo"] == 2
    # WO-1: 2,5 h + 30 min = 180 min; WO-2: 1 h = 60 min; total 240 min = 4 h.
    assert meses[6]["horas_aprobadas_wo"] == 4.0
    assert "minutos_reales" not in meses[6]
    assert meses[6]["cantidad_oc_suin"] == 0 and meses[6]["horas_aprobadas"] == 0
    assert meses[5]["cantidad_oc_suin"] == 1 and meses[5]["cantidad_wo"] == 0

    # Consolidado: suma las aplicaciones autorizadas.
    resp = await cliente.get(URL, headers=headers_con_token(token, CONSOLIDADO))
    assert resp.status_code == 200
    m6 = _del_anio(resp, 2092)[6]
    assert m6["cantidad_wo"] == 3
    assert m6["horas_aprobadas_wo"] == 11.12  # 240 + 427 min = 667 / 60


async def test_sin_permiso_valores_proyecto_ver_403(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["soporte.solicitudes_fabrica.ver"])
    resp = await cliente.get(URL, headers=headers_con_token(token, app.codigo))
    assert resp.status_code == 403


async def test_horas_y_minutos_reales_son_una_sola_cifra(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    app = await fabrica_aplicacion()
    await _sop(app.codigo, 1, "WO-A", "2093-02-10", "2", "30")  # 150 min
    await _sop(app.codigo, 2, "WO-B", "2093-02-11", "1", "45")  # 105 min
    _, token = await fabrica_usuario([app.codigo], permisos=["facturacion.valores_proyecto.ver"])
    resp = await cliente.get(URL, headers=headers_con_token(token, app.codigo))
    fila = _del_anio(resp, 2093)[2]
    assert fila["horas_aprobadas_wo"] == 4.25
    assert "minutos_reales" not in fila


async def test_facturadas_siguen_selector_por_texto_aplicacion(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    crm = await fabrica_aplicacion("CRM")
    bi = await fabrica_aplicacion("BI")
    await _fact(2094, 1, "OC-1", "1", "crm")
    await _fact(2094, 1, "OC-2", "2", "CRM ")
    await _fact(2094, 1, "OC-3", "4", "Crm")
    await _fact(2094, 1, "OC-4", "8", "BI")
    await _fact(2094, 1, "OC-5", "16", None)
    await _fact(2094, 1, "OC-6", "32", "Desconocida")
    _, token = await fabrica_usuario(
        [crm.codigo, bi.codigo], permisos=["facturacion.valores_proyecto.ver"]
    )

    resp = await cliente.get(URL, headers=headers_con_token(token, crm.codigo))
    fila = _del_anio(resp, 2094)[1]
    assert fila["cantidad_oc_suin"] == 3 and fila["horas_aprobadas"] == 7

    # Consolidado: cuentan todas, incluidas sin aplicación y valores desconocidos.
    resp = await cliente.get(URL, headers=headers_con_token(token, CONSOLIDADO))
    fila = _del_anio(resp, 2094)[1]
    assert fila["cantidad_oc_suin"] == 6 and fila["horas_aprobadas"] == 63


async def test_facturadas_coincidencia_con_tildes(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion("Integración")
    await _fact(2095, 2, "OC-1", "5", "Integracion")
    await _fact(2095, 2, "OC-2", "6", "  INTEGRACIÓN  ")
    await _fact(2095, 2, "OC-3", "9", "Otra")
    _, token = await fabrica_usuario([app.codigo], permisos=["facturacion.valores_proyecto.ver"])
    resp = await cliente.get(URL, headers=headers_con_token(token, app.codigo))
    fila = _del_anio(resp, 2095)[2]
    assert fila["cantidad_oc_suin"] == 2 and fila["horas_aprobadas"] == 11


URL_NE = "/api/facturacion/entregas-mes-wo/{ano}/{mes}/no-encontradas"


async def test_no_encontradas_detalle_y_cuenta(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    ap = app.codigo
    await _fact(2096, 3, "WO0000000001", "1", ap)  # cierra en otro mes: encontrada
    await _fact(2096, 3, "  wo0000000002 ", "2", ap)  # normalización: encontrada
    await _fact(2096, 3, "WO0000000003", "3", ap)  # no encontrada
    await _fact(2096, 3, "wo0000000003", "4.5", ap)  # misma OC: se agrupa
    await _fact(2096, 4, "WO0000000009", "9", ap)  # otro mes
    await _sop(app.codigo, 1, "WO0000000001", "2096-08-01")
    await _sop(app.codigo, 2, "WO0000000002", "2096-03-01")
    _, token = await fabrica_usuario([ap], permisos=["facturacion.valores_proyecto.ver"])
    h = headers_con_token(token, ap)

    resp = await cliente.get(URL_NE.format(ano=2096, mes=3), headers=h)
    assert resp.status_code == 200
    filas = resp.json()
    assert len(filas) == 1
    f = filas[0]
    assert f["oc_suin"] == "WO0000000003"
    assert f["filas"] == 2 and f["horas_aprobadas"] == 7.5
    assert f["aplicacion"] == ap
    assert set(f) >= {"fecha_operacion", "area", "pantalla", "tipo_requerimiento"}

    resp = await cliente.get(URL, headers=h)
    meses = _del_anio(resp, 2096)
    assert meses[3]["cantidad_no_encontradas"] == 1
    assert meses[4]["cantidad_no_encontradas"] == 1


async def test_no_encontradas_respeta_filtro_aplicacion(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    crm = await fabrica_aplicacion("CRM")
    bi = await fabrica_aplicacion("BI")
    await _fact(2097, 5, "WO-CRM", "1", "crm")
    await _fact(2097, 5, "WO-BI", "2", "BI")
    _, token = await fabrica_usuario(
        [crm.codigo, bi.codigo], permisos=["facturacion.valores_proyecto.ver"]
    )

    resp = await cliente.get(
        URL_NE.format(ano=2097, mes=5), headers=headers_con_token(token, crm.codigo)
    )
    assert [f["oc_suin"] for f in resp.json()] == ["WO-CRM"]

    resp = await cliente.get(
        URL_NE.format(ano=2097, mes=5), headers=headers_con_token(token, CONSOLIDADO)
    )
    assert {f["oc_suin"] for f in resp.json()} == {"WO-CRM", "WO-BI"}


async def test_wo_de_otra_aplicacion_no_cuenta_como_encontrada(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    a = await fabrica_aplicacion("CRM")
    b = await fabrica_aplicacion("BI")
    await _fact(2098, 6, "WO-X", "1", "crm")
    await _sop(b.codigo, 1, "WO-X", "2098-06-01")  # solo existe en otra aplicación
    _, token = await fabrica_usuario(
        [a.codigo, b.codigo], permisos=["facturacion.valores_proyecto.ver"]
    )

    h = headers_con_token(token, a.codigo)
    resp = await cliente.get(URL_NE.format(ano=2098, mes=6), headers=h)
    assert [f["oc_suin"] for f in resp.json()] == ["WO-X"]
    resp = await cliente.get(URL, headers=h)
    assert _del_anio(resp, 2098)[6]["cantidad_no_encontradas"] == 1

    # En consolidado sí se encuentra.
    h = headers_con_token(token, CONSOLIDADO)
    assert (await cliente.get(URL_NE.format(ano=2098, mes=6), headers=h)).json() == []


async def test_no_encontradas_sin_permiso_403(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["soporte.solicitudes_fabrica.ver"])
    resp = await cliente.get(
        URL_NE.format(ano=2099, mes=1), headers=headers_con_token(token, app.codigo)
    )
    assert resp.status_code == 403


async def test_facturadas_vinculo_por_aplicacion_id_y_antiguas_por_texto(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    a = await fabrica_aplicacion()
    b = await fabrica_aplicacion()
    fecha = datetime(2093, 3, 10, tzinfo=UTC)
    # Nueva: vinculada por código aunque el texto del Excel sea otro.
    await WoFacturada(
        aplicacion=a.nombre, aplicacion_original="Dynamics CRM", aplicacion_id=a.codigo,
        oc_suin="N1", fecha_operacion=fecha, horas_aprobadas=Decimal("1"),
    ).insert()
    # Vinculada a otra app, con texto parecido: no cuenta.
    await WoFacturada(
        aplicacion=a.nombre, aplicacion_id=b.codigo, oc_suin="N2", fecha_operacion=fecha,
    ).insert()
    # Antigua sin vínculo: por texto (nombre de la app).
    await WoFacturada(
        aplicacion=a.nombre, oc_suin="V1", fecha_operacion=fecha, horas_aprobadas=Decimal("2"),
    ).insert()
    # Antigua sin vínculo con texto ajeno: no cuenta.
    await WoFacturada(aplicacion="Otra cosa", oc_suin="V2", fecha_operacion=fecha).insert()
    _, token = await fabrica_usuario([a.codigo], permisos=["facturacion.valores_proyecto.ver"])
    resp = await cliente.get(URL, headers=headers_con_token(token, a.codigo))
    mes = _del_anio(resp, 2093)[3]
    assert mes["cantidad_oc_suin"] == 2
    assert mes["horas_aprobadas"] == 3


URL_NF = "/api/facturacion/entregas-mes-wo/{ano}/{mes}/wo-no-facturadas"


async def test_wo_no_facturadas_detalle_y_cuenta(cliente, fabrica_usuario, fabrica_aplicacion):
    a = await fabrica_aplicacion()
    b = await fabrica_aplicacion()
    ap = a.codigo
    # Facturada en otro mes y con otra aplicación (o sin homologar): igual cuenta como facturada.
    await _fact(2100, 9, "WO-FACT", "1", ap)
    await _fact(2100, 3, "  wo-norm ", "1", b.nombre)
    await _fact(2100, 3, "WO-OTRA", "1", None)
    await _sop(ap, 1, "WO-FACT", "2100-05-02")
    await _sop(ap, 2, "WO-NORM", "2100-05-03")  # normalización: facturada
    await _sop(ap, 3, "wo-otra", "2100-05-04")
    await _sop(ap, 4, "WO-SIN-OC", "2100-05-20", "1", "30")  # sale
    await _sop(ap, 5, "WO-SIN-OC", "2100-05-21", "9", "9")  # duplicada: no se cuenta dos veces
    await _sop(ap, 6, "WO-ANTES", "2100-05-10", "2", "")  # sale, ordenada antes
    await _sop(ap, 7, "WO-ABRIL", "2100-04-10")  # otro mes
    await _sop(b.codigo, 1, "WO-DE-B", "2100-05-11")  # otra aplicación
    await _sop(ap, 8, "", "2100-05-12")  # sin ID: no cuenta
    _, token = await fabrica_usuario([ap, b.codigo], permisos=["facturacion.valores_proyecto.ver"])
    h = headers_con_token(token, ap)

    resp = await cliente.get(URL_NF.format(ano=2100, mes=5), headers=h)
    assert resp.status_code == 200
    filas = resp.json()
    assert [f["work_order_id"] for f in filas] == ["WO-ANTES", "WO-SIN-OC"]
    assert filas[1]["horas_aprobadas"] == 1.5
    assert filas[0]["end_assignment_task_30"] == "2100-05-10"
    assert filas[0]["aplicacion_id"] == ap
    assert set(filas[0]) == {
        "work_order_id", "aplicacion_id", "summary", "assigned_to", "status_wo",
        "end_assignment_task_30", "horas_aprobadas",
    }

    meses = _del_anio(await cliente.get(URL, headers=h), 2100)
    assert meses[5]["cantidad_wo"] == 5
    assert meses[5]["cantidad_wo_no_facturadas"] == 2
    assert meses[4]["cantidad_wo_no_facturadas"] == 1

    # Consolidado: se suma la WO de la otra aplicación.
    hc = headers_con_token(token, CONSOLIDADO)
    resp = await cliente.get(URL_NF.format(ano=2100, mes=5), headers=hc)
    assert {f["work_order_id"] for f in resp.json()} == {"WO-ANTES", "WO-SIN-OC", "WO-DE-B"}


async def test_wo_no_facturadas_sin_permiso_403(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["soporte.solicitudes_fabrica.ver"])
    resp = await cliente.get(
        URL_NF.format(ano=2101, mes=1), headers=headers_con_token(token, app.codigo)
    )
    assert resp.status_code == 403
