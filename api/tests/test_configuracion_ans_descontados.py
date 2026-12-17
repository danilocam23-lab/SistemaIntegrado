# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""PUT /configuracion/{clave}: la clave de ANS descontados admite el permiso de Facturación."""
from app.documents.configuracion import Configuracion

CLAVE = "facturacion.ans_descontados.manual_rows"


def _h(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


async def _limpiar(clave: str) -> None:
    for c in await Configuracion.find(Configuracion.clave == clave).to_list():
        await c.delete()


async def test_put_ans_con_permiso_editar_de_facturacion(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["facturacion.ans_descontados.editar"])
    try:
        r = await cliente.put(f"/api/configuracion/{CLAVE}", json={"valor": "[]"},
                              headers=_h(token))
        assert r.status_code == 200, r.text
    finally:
        await _limpiar(CLAVE)


async def test_put_otra_clave_con_permiso_de_facturacion_403(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["facturacion.ans_descontados.editar"])
    r = await cliente.put("/api/configuracion/otra_clave_x", json={"valor": "1"},
                          headers=_h(token))
    assert r.status_code == 403


async def test_put_ans_sin_permisos_403(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["facturacion.ans_descontados.ver"])
    r = await cliente.put(f"/api/configuracion/{CLAVE}", json={"valor": "[]"}, headers=_h(token))
    assert r.status_code == 403


async def test_put_ans_con_configuracion_editar_sigue_funcionando(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["admin.configuracion.editar"])
    try:
        r = await cliente.put(f"/api/configuracion/{CLAVE}", json={"valor": "[]"},
                              headers=_h(token))
        assert r.status_code == 200, r.text
    finally:
        await _limpiar(CLAVE)


async def test_put_general_con_permiso_general_editar(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    clave = "facturacion.general.manual_rows"
    _, token = await fabrica_usuario([app.codigo], permisos=["facturacion.general.editar"])
    try:
        r = await cliente.put(f"/api/configuracion/{clave}", json={"valor": "[]"},
                              headers=_h(token))
        assert r.status_code == 200, r.text
    finally:
        await _limpiar(clave)


async def test_permisos_de_facturacion_no_se_cruzan(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["facturacion.general.editar"])
    r = await cliente.put(f"/api/configuracion/{CLAVE}", json={"valor": "[]"}, headers=_h(token))
    assert r.status_code == 403
