# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Carga automática de Solicitudes Fábrica: huella del archivo, reemplazo sin ventana
vacía con preservación de anotaciones ANS y retiro del listado completo."""
import pytest

from app.documents.soporte_solicitud_fabrica import (
    SoporteSolicitudFabrica,
    SoporteSolicitudFabricaSyncLog,
)
from app.repositories.soporte_solicitudes_fabrica_repository import (
    SoporteSolicitudesFabricaRepository,
)
from app.services.soporte_solicitudes_fabrica_service import SoporteSolicitudesFabricaService
from tests.conftest import headers_con_token


def _fila(n: int, wo: str, **extra: str) -> dict:
    return {
        "fila_origen": n,
        "lider": "L",
        "squad": "S",
        "datos": {"Work Order ID": wo, **extra},
    }


@pytest.fixture
async def carga(monkeypatch, tmp_path, fabrica_aplicacion):
    """Excel falso en disco; el parseo devuelve una fila válida de una app de prueba."""
    app = await fabrica_aplicacion()
    await SoporteSolicitudFabricaSyncLog.find_all().delete()
    archivo = tmp_path / "Solicitudes Fabrica soporte.xlsx"
    archivo.write_bytes(b"contenido-1")

    async def localizar():
        return archivo, None

    async def parsear(contenido, codigos):
        return {
            "headers": ["Work Order ID"],
            "validos": [
                {"aplicacion_id": app.codigo, **_fila(1, "WO-1")},
            ],
            "errores": [],
            "total_encontrados": 1,
        }

    monkeypatch.setattr(
        SoporteSolicitudesFabricaService,
        "localizar_archivo_carga_automatica",
        staticmethod(localizar),
    )
    monkeypatch.setattr(
        SoporteSolicitudesFabricaService, "_parsear_y_validar", staticmethod(parsear)
    )
    return archivo, app


async def test_mismo_hash_no_procesa(carga):
    archivo, app = carga
    primero = await SoporteSolicitudesFabricaService.sincronizar_automatico()
    assert primero is not None and primero["registros_creados"] >= 1
    log = await SoporteSolicitudFabricaSyncLog.find_one(
        SoporteSolicitudFabricaSyncLog.aplicacion_id == "__todas__"
    )
    assert log is not None and log.hash_archivo

    segundo = await SoporteSolicitudesFabricaService.sincronizar_automatico()
    assert segundo is not None and segundo["sin_cambios"] is True
    assert await SoporteSolicitudFabricaSyncLog.find_all().count() == 1


async def test_hash_distinto_procesa(carga):
    archivo, app = carga
    await SoporteSolicitudesFabricaService.sincronizar_automatico()
    archivo.write_bytes(b"contenido-2")
    resultado = await SoporteSolicitudesFabricaService.sincronizar_automatico()
    assert resultado is not None and "sin_cambios" not in resultado
    logs = await SoporteSolicitudFabricaSyncLog.find_all().to_list()
    assert len(logs) == 2 and len({lg.hash_archivo for lg in logs}) == 2


async def test_forzar_procesa_aunque_no_cambie(carga):
    await SoporteSolicitudesFabricaService.sincronizar_automatico()
    resultado = await SoporteSolicitudesFabricaService.sincronizar_automatico(forzar=True)
    assert resultado is not None and "sin_cambios" not in resultado


async def test_reemplazo_preserva_ans_y_reemplaza(fabrica_aplicacion):
    app = await fabrica_aplicacion()
    await SoporteSolicitudFabrica(
        aplicacion_id=app.codigo, fila_origen=1, lider="L", squad="S",
        datos={
            "Work Order ID": "WO-A",
            "Summary": "viejo",
            "Se_levanto_ANS_Cumplimiento": "SI",
            "Observaciones_ANS_Cumplimiento": "nota",
        },
    ).insert()
    await SoporteSolicitudFabrica(
        aplicacion_id=app.codigo, fila_origen=2, lider="L", squad="S",
        datos={"Work Order ID": "WO-VIEJA"},
    ).insert()

    n = await SoporteSolicitudesFabricaRepository.reemplazar_todo(
        app.codigo, [_fila(1, "WO-A", Summary="nuevo"), _fila(2, "WO-B")]
    )
    assert n == 2
    docs = await SoporteSolicitudFabrica.find({"aplicacion_id": app.codigo}).to_list()
    por_wo = {d.datos["Work Order ID"]: d for d in docs}
    assert set(por_wo) == {"WO-A", "WO-B"} and len(docs) == 2
    assert por_wo["WO-A"].datos["Summary"] == "nuevo"
    assert por_wo["WO-A"].datos["Se_levanto_ANS_Cumplimiento"] == "SI"
    assert por_wo["WO-A"].datos["Observaciones_ANS_Cumplimiento"] == "nota"


async def test_reemplazo_fallido_no_deja_coleccion_vacia(fabrica_aplicacion, monkeypatch):
    app = await fabrica_aplicacion()
    await SoporteSolicitudFabrica(
        aplicacion_id=app.codigo, fila_origen=1, lider="L", squad="S",
        datos={"Work Order ID": "WO-A"},
    ).insert()

    async def falla(*_a, **_k):
        raise RuntimeError("fallo simulado")

    monkeypatch.setattr(SoporteSolicitudFabrica, "insert_many", falla)
    with pytest.raises(RuntimeError):
        await SoporteSolicitudesFabricaRepository.reemplazar_todo(app.codigo, [_fila(1, "WO-N")])
    docs = await SoporteSolicitudFabrica.find({"aplicacion_id": app.codigo}).to_list()
    assert [d.datos["Work Order ID"] for d in docs] == ["WO-A"]


async def test_listado_completo_retirado(cliente, fabrica_usuario, fabrica_aplicacion):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=["soporte.solicitudes_fabrica.ver"])
    resp = await cliente.get(
        "/api/soporte/solicitudes-fabrica", headers=headers_con_token(token, app.codigo)
    )
    assert resp.status_code in (404, 405)
    pagina = await cliente.get(
        "/api/soporte/solicitudes-fabrica/pagina", headers=headers_con_token(token, app.codigo)
    )
    assert pagina.status_code == 200
