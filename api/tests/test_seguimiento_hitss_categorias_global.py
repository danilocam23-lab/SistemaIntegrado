# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Catálogo Seguimiento Hitss: global a todos los squads y con permisos propios."""
import uuid

from app.documents.seguimiento_hitss_categoria import SeguimientoHitssCategoria
from tests.conftest import CONSOLIDADO, headers_con_token

URL = "/api/seguimiento-hitss-categorias"


async def _crear(nombre: str) -> SeguimientoHitssCategoria:
    return await SeguimientoHitssCategoria(
        aplicacion_id="global", categoria=nombre, ejemplo_real="ej"
    ).insert()


async def test_listado_global_visible_desde_cualquier_aplicacion(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    app_a = await fabrica_aplicacion()
    app_b = await fabrica_aplicacion()
    nombre = f"cat-{uuid.uuid4().hex[:8]}"
    doc = await _crear(nombre)
    try:
        for app in (app_a, app_b):
            _, token = await fabrica_usuario([app.codigo], permisos=["admin.configuracion.ver"])
            r = await cliente.get(URL, headers=headers_con_token(token, app.codigo))
            assert r.status_code == 200, r.text
            assert nombre in [c["categoria"] for c in r.json()]
    finally:
        await doc.delete()


async def test_lectura_con_requerimientos_ver(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    nombre = f"cat-{uuid.uuid4().hex[:8]}"
    doc = await _crear(nombre)
    try:
        _, token = await fabrica_usuario([app.codigo], permisos=["requerimientos.ver"])
        r = await cliente.get(URL, headers=headers_con_token(token, app.codigo))
        assert r.status_code == 200, r.text
        assert nombre in [c["categoria"] for c in r.json()]
    finally:
        await doc.delete()


async def test_lectura_sin_permisos_403(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["facturacion.general.ver"])
    r = await cliente.get(URL, headers=headers_con_token(token, app.codigo))
    assert r.status_code == 403


async def test_escritura_sin_editar_403(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario(
        [app.codigo], permisos=["admin.configuracion.ver", "requerimientos.ver"]
    )
    r = await cliente.post(
        URL, json={"categoria": "x", "ejemplo_real": ""},
        headers=headers_con_token(token, app.codigo),
    )
    assert r.status_code == 403


async def test_crear_es_global_y_duplicado_409(cliente, fabrica_usuario, fabrica_aplicacion):
    app_a = await fabrica_aplicacion()
    app_b = await fabrica_aplicacion()
    nombre = f"cat-{uuid.uuid4().hex[:8]}"
    _, token_a = await fabrica_usuario([app_a.codigo], permisos=["admin.configuracion.editar"])
    _, token_b = await fabrica_usuario([app_b.codigo], permisos=["admin.configuracion.editar"])
    try:
        r = await cliente.post(
            URL, json={"categoria": nombre, "ejemplo_real": "e"},
            headers=headers_con_token(token_a, app_a.codigo),
        )
        assert r.status_code == 201, r.text
        assert r.json()["aplicacion_id"] == "global"
        r2 = await cliente.post(
            URL, json={"categoria": nombre, "ejemplo_real": ""},
            headers=headers_con_token(token_b, app_b.codigo),
        )
        assert r2.status_code == 409
        assert r2.json()["detail"] == "Ya existe una categoría con ese nombre"
    finally:
        for d in await SeguimientoHitssCategoria.find({"categoria": nombre}).to_list():
            await d.delete()


async def test_escritura_funciona_en_consolidado(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    nombre = f"cat-{uuid.uuid4().hex[:8]}"
    _, token = await fabrica_usuario([app.codigo], permisos=["admin.configuracion.editar"])
    try:
        r = await cliente.post(
            URL, json={"categoria": nombre, "ejemplo_real": ""},
            headers=headers_con_token(token, CONSOLIDADO),
        )
        assert r.status_code == 201, r.text
    finally:
        for d in await SeguimientoHitssCategoria.find({"categoria": nombre}).to_list():
            await d.delete()
