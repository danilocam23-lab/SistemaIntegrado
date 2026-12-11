# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""``dashboard.soporte.ver`` basta para leer el dashboard de soporte, y nada más."""
import pytest

from tests.conftest import headers_con_token

RUTAS_DASHBOARD = [
    "/api/soporte/dashboard-opciones",
    "/api/soporte/dashboard-agregado",
    "/api/soporte/dashboard-detalle?dimension=lider",
]


@pytest.mark.parametrize("ruta", RUTAS_DASHBOARD)
async def test_solo_dashboard_soporte_ver_lee_dashboard(
    cliente, fabrica_usuario, fabrica_aplicacion, ruta
):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["dashboard.soporte.ver"])
    resp = await cliente.get(ruta, headers=headers_con_token(token, app.codigo))
    assert resp.status_code == 200, resp.text


@pytest.mark.parametrize("ruta", RUTAS_DASHBOARD)
async def test_permiso_de_solicitudes_fabrica_sigue_valiendo(
    cliente, fabrica_usuario, fabrica_aplicacion, ruta
):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["soporte.solicitudes_fabrica.ver"])
    resp = await cliente.get(ruta, headers=headers_con_token(token, app.codigo))
    assert resp.status_code == 200, resp.text


@pytest.mark.parametrize("ruta", RUTAS_DASHBOARD)
async def test_sin_ninguno_de_los_permisos_403(
    cliente, fabrica_usuario, fabrica_aplicacion, ruta
):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["requerimientos.ver"])
    resp = await cliente.get(ruta, headers=headers_con_token(token, app.codigo))
    assert resp.status_code == 403


async def test_dashboard_soporte_ver_no_abre_otros_endpoints_de_soporte(
    cliente, fabrica_usuario, fabrica_aplicacion
):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["dashboard.soporte.ver"])
    cabeceras = headers_con_token(token, app.codigo)
    for ruta in ("/api/soporte/solicitudes-fabrica/resumen",
                 "/api/soporte/solicitudes-fabrica/pagina"):
        resp = await cliente.get(ruta, headers=cabeceras)
        assert resp.status_code == 403, ruta
