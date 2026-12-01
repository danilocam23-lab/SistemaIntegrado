# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""`garantia` solo cuenta rechazos (se factura); `no_facturable` es lo que liquida 0."""
from datetime import datetime
from decimal import Decimal

from app.documents.enums import TipoCosto
from app.documents.requerimiento import Entrega, Solicitud
from app.documents.tarifa import Tarifa
from tests.test_requerimientos_reglas import _req, entorno  # noqa: F401


async def test_endpoint_liquidacion_incluye_no_facturable(cliente, entorno):  # noqa: F811
    app, h = entorno
    await Tarifa(aplicacion_id=app.codigo, anio=2106, valor_hora=Decimal("10")).insert()
    fecha = datetime(2106, 1, 10)
    req = await _req(
        app.codigo,
        "REQ-LIQ-NF",
        solicitud=Solicitud(codigo_sc="SC-NF", squad_id=app.codigo, tipo_costo=TipoCosto.TYM),
        entregas=[
            Entrega(numero=1, horas=Decimal("5"), garantia=True, numero_garantia=2,
                    fecha_aprobacion=fecha),
            Entrega(numero=2, horas=Decimal("7"), no_facturable=True, fecha_aprobacion=fecha),
        ],
    )
    resp = await cliente.get(f"/api/requerimientos/{req.codigo_req}/liquidacion", headers=h)
    assert resp.status_code == 200
    cuerpo = resp.json()
    por_numero = {e["numero"]: e for e in cuerpo["entregas"]}
    assert por_numero[1] == {"numero": 1, "valor": 50.0, "no_facturable": False}
    assert por_numero[2] == {"numero": 2, "valor": 0.0, "no_facturable": True}
    assert cuerpo["total"] == 50.0


async def test_post_entrega_persiste_no_facturable_y_reemplazo_sin_campo_lo_conserva(
    cliente, entorno  # noqa: F811
):
    app, h = entorno
    req = await _req(app.codigo, "REQ-NF-POST")
    base = {"numero": 1, "horas": 5, "fecha_comprometida": "2026-02-01T00:00:00"}
    resp = await cliente.post(
        f"/api/requerimientos/{req.id}/entregas", json={**base, "no_facturable": True}, headers=h
    )
    assert resp.status_code == 200
    assert resp.json()["entregas"][0]["no_facturable"] is True
    leido = await cliente.get(f"/api/requerimientos/{req.id}", headers=h)
    assert leido.json()["entregas"][0]["no_facturable"] is True

    # Reemplazo sin enviar el campo: se conserva.
    resp = await cliente.post(
        f"/api/requerimientos/{req.id}/entregas", json={**base, "horas": 6}, headers=h
    )
    assert resp.status_code == 200
    entrega = resp.json()["entregas"][0]
    assert entrega["horas"] == 6
    assert entrega["no_facturable"] is True

    # Enviado explícito en False: sí lo cambia.
    resp = await cliente.post(
        f"/api/requerimientos/{req.id}/entregas", json={**base, "no_facturable": False}, headers=h
    )
    assert resp.json()["entregas"][0]["no_facturable"] is False
