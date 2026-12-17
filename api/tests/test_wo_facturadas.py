# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Tests de `/api/wo-facturadas`: listado global y carga desde Excel."""
import pytest

from app.documents.homologacion_aplicacion import HomologacionAplicacion
from app.documents.wo_facturada import WoFacturada
from tests.conftest import headers_con_token

_VER = "soporte.wo_facturadas.ver"
_EDITAR = "soporte.wo_facturadas.editar"


@pytest.fixture(autouse=True)
async def _limpiar_wo(cliente):
    """Datos globales: la colección se comparte entre tests, se vacía antes de cada uno."""
    await WoFacturada.find_all().delete()
    await HomologacionAplicacion.find_all().delete()


def _fila(**extra):
    base = {
        "area": "TI", "oc_suin": "OC-1", "fecha_operacion": "2026-03-15",
        "pantalla": "P1", "tipo_requerimiento": "Mejora", "numero_devoluciones": 1,
        "aplicacion": None, "horas_aprobadas": "1.234,5", "acta_aceptacion": "A-1",
        "costo_oc": "$ 2,000.50",
    }
    return {**base, **extra}


def _cuerpo(modo, filas):
    return {"archivo": "x.xlsx", "hoja": "H1", "modo": modo, "filas": filas}


async def test_listar_devuelve_todo_con_cualquier_cabecera(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    a, b = await fabrica_aplicacion(), await fabrica_aplicacion()
    await WoFacturada(aplicacion_id=a.codigo, oc_suin="A").insert()
    await WoFacturada(aplicacion_id=b.codigo, oc_suin="B").insert()
    await WoFacturada(oc_suin="N").insert()
    _, token = await fabrica_usuario([a.codigo, b.codigo], permisos=[_VER])
    for cab in (a.codigo, b.codigo, "__todas__", None):
        resp = await cliente.get("/api/wo-facturadas", headers=headers_con_token(token, cab))
        assert resp.status_code == 200, cab
        assert sorted(f["oc_suin"] for f in resp.json()) == ["A", "B", "N"]


async def test_carga_por_mes_anade(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    await WoFacturada(aplicacion_id=app.codigo, oc_suin="previa").insert()
    _, token = await fabrica_usuario([app.codigo], permisos=[_VER, _EDITAR])
    h = headers_con_token(token, app.codigo)
    resp = await cliente.post(
        "/api/wo-facturadas/carga", headers=h, json=_cuerpo("por_mes", [_fila(), {}, _fila(
            fecha_operacion=45000)])
    )
    assert resp.status_code == 200
    assert resp.json() == {
        "modo": "por_mes", "insertadas": 2, "eliminadas": 0,
        "omitidas_sin_oc": 1, "sin_homologar": [],
    }
    docs = await WoFacturada.find_all().to_list()
    assert len(docs) == 3
    nuevo = next(d for d in docs if d.oc_suin == "OC-1" and d.fecha_operacion.year == 2026)
    assert float(nuevo.horas_aprobadas) == 1234.5
    assert float(nuevo.costo_oc) == 2000.5
    lista = (await cliente.get("/api/wo-facturadas", headers=h)).json()
    assert isinstance(lista[0]["horas_aprobadas"], float) or lista[0]["horas_aprobadas"] is None


async def test_carga_completo_borra_todo(cliente, fabrica_usuario, fabrica_aplicacion):
    a, b = await fabrica_aplicacion(), await fabrica_aplicacion()
    await WoFacturada(aplicacion_id=a.codigo, oc_suin="vieja").insert()
    await WoFacturada(aplicacion_id=b.codigo, oc_suin="otra").insert()
    await WoFacturada(oc_suin="sin_app").insert()
    _, token = await fabrica_usuario([a.codigo, b.codigo], permisos=[_EDITAR])
    resp = await cliente.post(
        "/api/wo-facturadas/carga",
        headers=headers_con_token(token, a.codigo),
        json=_cuerpo("completo", [_fila(oc_suin="nueva")]),
    )
    assert resp.status_code == 200
    assert resp.json() == {
        "modo": "completo", "insertadas": 1, "eliminadas": 3,
        "omitidas_sin_oc": 0, "sin_homologar": [],
    }
    assert [d.oc_suin for d in await WoFacturada.find_all().to_list()] == ["nueva"]


async def test_error_de_tipo_no_escribe_nada(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    await WoFacturada(aplicacion_id=app.codigo, oc_suin="previa").insert()
    _, token = await fabrica_usuario([app.codigo], permisos=[_EDITAR])
    resp = await cliente.post(
        "/api/wo-facturadas/carga",
        headers=headers_con_token(token, app.codigo),
        json=_cuerpo("completo", [_fila(), _fila(numero_devoluciones="abc")]),
    )
    assert resp.status_code == 422
    assert resp.json()["errores"][0]["fila"] == 3
    docs = await WoFacturada.find_all().to_list()
    assert [d.oc_suin for d in docs] == ["previa"]


async def test_carga_ok_en_consolidado(cliente, superadmin_token):
    resp = await cliente.post(
        "/api/wo-facturadas/carga",
        headers=headers_con_token(superadmin_token, "__todas__"),
        json=_cuerpo("por_mes", [_fila()]),
    )
    assert resp.status_code == 200
    assert resp.json()["insertadas"] == 1


async def test_sin_permiso_editar_403(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=[_VER])
    resp = await cliente.post(
        "/api/wo-facturadas/carga",
        headers=headers_con_token(token, app.codigo),
        json=_cuerpo("por_mes", [_fila()]),
    )
    assert resp.status_code == 403


async def test_fila_sin_oc_se_omite_y_se_cuenta(cliente, superadmin_token):
    h = headers_con_token(superadmin_token, "__todas__")
    filas = [
        _fila(oc_suin=None, costo_oc="abc"), _fila(oc_suin="  "), _fila(oc_suin=""), _fila(),
    ]
    resp = await cliente.post("/api/wo-facturadas/carga", headers=h, json=_cuerpo("por_mes", filas))
    assert resp.status_code == 200
    assert resp.json()["insertadas"] == 1
    assert resp.json()["omitidas_sin_oc"] == 3


async def test_ninguna_fila_con_oc_422(cliente, superadmin_token):
    h = headers_con_token(superadmin_token, "__todas__")
    resp = await cliente.post(
        "/api/wo-facturadas/carga", headers=h, json=_cuerpo("completo", [_fila(oc_suin=None), {}])
    )
    assert resp.status_code == 422
    cuerpo = resp.json()
    assert cuerpo["errores"][0]["mensaje"] == "Ninguna fila tiene OC SUIN"
    assert cuerpo["total_recibidas"] == 2
    assert cuerpo["omitidas_sin_oc"] == 2


async def test_sin_limite_de_filas_inserta_en_lotes(cliente, superadmin_token, monkeypatch):
    monkeypatch.setattr("app.api.wo_facturadas.LOTE_INSERT", 2)
    h = headers_con_token(superadmin_token, "__todas__")
    filas = [_fila(oc_suin=f"OC-{n}") for n in range(5)] + [_fila(oc_suin=None)]
    resp = await cliente.post(
        "/api/wo-facturadas/carga", headers=h, json=_cuerpo("completo", filas)
    )
    assert resp.status_code == 200
    assert resp.json()["insertadas"] == 5
    assert resp.json()["omitidas_sin_oc"] == 1
    assert await WoFacturada.find_all().count() == 5


async def test_mensaje_con_etiqueta_y_valor(cliente, superadmin_token):
    h = headers_con_token(superadmin_token, "__todas__")
    resp = await cliente.post(
        "/api/wo-facturadas/carga", headers=h,
        json=_cuerpo("por_mes", [_fila(oc_suin=None), _fila(costo_oc="abc")]),
    )
    assert resp.status_code == 422
    assert resp.json()["errores"] == [
        {"fila": 3, "mensaje": "Costo OC: valor 'abc' no es un número válido"}
    ]
    assert resp.json()["omitidas_sin_oc"] == 1


def test_parseo_decimales_colombiano():
    from decimal import Decimal

    from app.api.wo_facturadas import _decimal

    casos = {
        "$ 1.500.000": "1500000", "1.500": "1500", "1,5": "1.5", "7.25": "7.25",
        "1.234,56": "1234.56", "1,234.56": "1234.56", "0.500": "0.5", "12,000": "12000",
    }
    for texto, esperado in casos.items():
        assert _decimal(texto) == Decimal(esperado), texto
    assert _decimal(1.5) == Decimal("1.5")


def test_parseo_fechas_texto_dia_primero():
    from datetime import datetime

    from app.api.wo_facturadas import _fecha

    ok = {
        "04/02/2026 14:50:32": datetime(2026, 2, 4, 14, 50, 32),
        " 4/2/2026 ": datetime(2026, 2, 4),
        "04-02-2026": datetime(2026, 2, 4),
        "04.02.2026 14:50": datetime(2026, 2, 4, 14, 50),
        "04/02/2026 2:50:32 p. m.": datetime(2026, 2, 4, 14, 50, 32),
        "04/02/2026 12:05 a. m.": datetime(2026, 2, 4, 0, 5),
        "04/02/2026 12:05 PM": datetime(2026, 2, 4, 12, 5),
        "2026-02-04": datetime(2026, 2, 4),
        "2026-02-04T14:50:32": datetime(2026, 2, 4, 14, 50, 32),
        "2026-02-04 14:50:32": datetime(2026, 2, 4, 14, 50, 32),
    }
    for texto, esperado in ok.items():
        assert _fecha(texto).replace(tzinfo=None) == esperado, texto
    assert _fecha(46057).date().isoformat() == "2026-02-04"
    for malo in ("31/02/2026", "04/02/26", "04/13/2026", "04/02/2026 25:00"):
        with pytest.raises(ValueError):
            _fecha(malo)


async def test_carga_fecha_texto_y_get_iso(cliente, superadmin_token):
    h = headers_con_token(superadmin_token, "__todas__")
    resp = await cliente.post(
        "/api/wo-facturadas/carga", headers=h,
        json=_cuerpo("completo", [_fila(fecha_operacion="04/02/2026 14:50:32")]),
    )
    assert resp.status_code == 200
    lista = (await cliente.get("/api/wo-facturadas", headers=h)).json()
    assert lista[0]["fecha_operacion"].startswith("2026-02-04")
    bad = await cliente.post(
        "/api/wo-facturadas/carga", headers=h,
        json=_cuerpo("completo", [_fila(fecha_operacion="04/02/26")]),
    )
    assert bad.status_code == 422
    assert "Fecha de operación: valor '04/02/26'" in bad.json()["errores"][0]["mensaje"]


async def _sembrar(n):
    from datetime import datetime
    from decimal import Decimal
    for i in range(n):
        await WoFacturada(
            oc_suin=f"OC-{i}", fecha_operacion=datetime(2026, 1, 1 + i),
            horas_aprobadas=Decimal("1.5"), costo_oc=Decimal("100.25"),
            cargado_por="x@y.z", lote_id="L1",
        ).insert()


async def test_pagina_total_orden_y_segunda_pagina(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    await _sembrar(5)
    _, token = await fabrica_usuario([app.codigo], permisos=[_VER])
    h = headers_con_token(token, None)
    r1 = (await cliente.get("/api/wo-facturadas/pagina?pagina=1&tamanio=2", headers=h)).json()
    assert (r1["total"], r1["total_paginas"], r1["pagina"], r1["tamanio"]) == (5, 3, 1, 2)
    assert [f["oc_suin"] for f in r1["registros"]] == ["OC-4", "OC-3"]
    r2 = (await cliente.get("/api/wo-facturadas/pagina?pagina=2&tamanio=2", headers=h)).json()
    assert [f["oc_suin"] for f in r2["registros"]] == ["OC-2", "OC-1"]
    r4 = (await cliente.get("/api/wo-facturadas/pagina?pagina=9&tamanio=2", headers=h)).json()
    assert r4["registros"] == [] and r4["total"] == 5


async def test_pagina_proyeccion_y_decimales(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    await _sembrar(1)
    _, token = await fabrica_usuario([app.codigo], permisos=[_VER])
    h = headers_con_token(token, None)
    for ruta in ("/api/wo-facturadas/pagina", "/api/wo-facturadas"):
        resp = (await cliente.get(ruta, headers=h)).json()
        fila = resp["registros"][0] if isinstance(resp, dict) else resp[0]
        assert "cargado_por" not in fila and "lote_id" not in fila
        assert fila["horas_aprobadas"] == 1.5 and fila["costo_oc"] == 100.25
        assert isinstance(fila["id"], str) and fila["fecha_operacion"].startswith("2026-01-01")
        assert fila["area"] is None


async def test_pagina_sin_permiso_403(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=[])
    resp = await cliente.get("/api/wo-facturadas/pagina", headers=headers_con_token(token, None))
    assert resp.status_code == 403


# --- Homologación de aplicaciones ---

async def _crear_app(codigo, nombre):
    from app.documents.aplicacion import Aplicacion
    ap = await Aplicacion.find_one({"codigo": codigo})
    if ap is None:
        ap = await Aplicacion(codigo=codigo, nombre=nombre).insert()
    return ap


async def test_resolver_guardada_nombre_ninguna():
    from app.services.homologacion_aplicacion import resolver_aplicaciones
    await _crear_app("crm-h", "CRM Homolog")
    await _crear_app("bi-h", "BI Homolog")
    await HomologacionAplicacion(
        valor_normalizado="dynamics crm", valor="Dynamics CRM", aplicacion_codigo="crm-h"
    ).insert()
    # La guardada gana aunque el texto coincida con el nombre de otra aplicación.
    await HomologacionAplicacion(
        valor_normalizado="bi homolog", valor="BI Homolog", aplicacion_codigo="crm-h"
    ).insert()
    res = await resolver_aplicaciones(["  Dynamics   CRM ", "BI HOMOLOG", "bi-h", "Zzz", "", None])
    assert res["dynamics crm"] == ("crm-h", "guardada")
    assert res["bi homolog"] == ("crm-h", "guardada")
    assert res["bi-h"] == ("bi-h", "nombre")
    assert res["zzz"] == (None, None)
    assert "" not in res and len(res) == 4


async def test_put_codigo_invalido_422_y_upsert(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=[_VER, _EDITAR])
    h = headers_con_token(token, None)
    malo = await cliente.put(
        "/api/wo-facturadas/homologaciones", headers=h,
        json={"homologaciones": [{"valor": "X", "aplicacion_codigo": "no-existe"}]},
    )
    assert malo.status_code == 422
    assert await HomologacionAplicacion.find_all().count() == 0
    for _ in range(2):  # idempotente
        ok = await cliente.put(
            "/api/wo-facturadas/homologaciones", headers=h,
            json={"homologaciones": [{"valor": " Dynamics  CRM", "aplicacion_codigo": app.codigo}]},
        )
        assert ok.status_code == 200
    assert ok.json() == [{
        "valor": "Dynamics  CRM", "valor_normalizado": "dynamics crm",
        "aplicacion_codigo": app.codigo, "aplicacion_nombre": app.nombre,
    }]
    assert (await cliente.get("/api/wo-facturadas/homologaciones", headers=h)).json() == ok.json()
    res = await cliente.post(
        "/api/wo-facturadas/homologaciones/resolver", headers=h,
        json={"valores": ["dynamics crm", "DYNAMICS CRM", "otro", " "]},
    )
    assert res.json() == [
        {"valor": "dynamics crm", "valor_normalizado": "dynamics crm",
         "aplicacion_codigo": app.codigo, "aplicacion_nombre": app.nombre, "origen": "guardada"},
        {"valor": "otro", "valor_normalizado": "otro", "aplicacion_codigo": None,
         "aplicacion_nombre": None, "origen": None},
    ]


async def test_put_sin_editar_403(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=[_VER])
    h = headers_con_token(token, None)
    resp = await cliente.put(
        "/api/wo-facturadas/homologaciones", headers=h,
        json={"homologaciones": [{"valor": "X", "aplicacion_codigo": app.codigo}]},
    )
    assert resp.status_code == 403
    assert (await cliente.get("/api/wo-facturadas/homologaciones", headers=h)).status_code == 200


async def test_carga_sin_homologar_se_guarda_con_texto_original(cliente, superadmin_token):
    h = headers_con_token(superadmin_token, "__todas__")
    await WoFacturada(oc_suin="previa").insert()
    filas = [_fila(aplicacion=" Dynamics Zeta "), _fila(oc_suin="OC-2", aplicacion="Dynamics Zeta")]
    resp = await cliente.post(
        "/api/wo-facturadas/carga", headers=h, json=_cuerpo("completo", filas)
    )
    assert resp.status_code == 200
    cuerpo = resp.json()
    assert cuerpo["sin_homologar"] == ["Dynamics Zeta"]
    assert cuerpo["insertadas"] == 2
    docs = {d.oc_suin: d for d in await WoFacturada.find_all().to_list()}
    assert set(docs) == {"OC-1", "OC-2"}
    assert docs["OC-1"].aplicacion == "Dynamics Zeta"
    assert docs["OC-1"].aplicacion_original == "Dynamics Zeta"
    assert docs["OC-1"].aplicacion_id is None


async def test_carga_con_homologacion_guarda_nombre_original_y_codigo(cliente, superadmin_token):
    crm = await _crear_app("crm-c", "CRM")
    await HomologacionAplicacion(
        valor_normalizado="dynamics crm", valor="Dynamics CRM", aplicacion_codigo=crm.codigo
    ).insert()
    h = headers_con_token(superadmin_token, "__todas__")
    filas = [_fila(aplicacion="Dynamics CRM"), _fila(oc_suin="OC-2"), _fila(
        oc_suin="OC-3", aplicacion="crm")]
    resp = await cliente.post(
        "/api/wo-facturadas/carga", headers=h, json=_cuerpo("completo", filas)
    )
    assert resp.status_code == 200
    docs = {d.oc_suin: d for d in await WoFacturada.find_all().to_list()}
    assert docs["OC-1"].aplicacion == "CRM"
    assert docs["OC-1"].aplicacion_original == "Dynamics CRM"
    assert docs["OC-1"].aplicacion_id == "crm-c"
    assert docs["OC-2"].aplicacion is None and docs["OC-2"].aplicacion_original is None
    assert docs["OC-2"].aplicacion_id is None
    assert docs["OC-3"].aplicacion == "CRM" and docs["OC-3"].aplicacion_id == "crm-c"
