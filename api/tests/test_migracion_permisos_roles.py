# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Migración de arranque: concede ``personas.ver_valores`` a roles de sistema existentes."""
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.bootstrap import migrar_permisos_roles_base
from app.documents.rol import Rol
from app.security.rbac import PERMISOS_CATALOGO, ROLES_BASE

PERMISO = "personas.ver_valores"


async def _rol(clave: str) -> Rol:
    rol = await Rol.find_one(Rol.clave == clave)
    assert rol is not None
    return rol


async def test_rol_base_existente_sin_el_permiso_lo_recibe_sin_alterar_el_resto():
    rol = await _rol("viewer")
    rol.permisos = [p for p in rol.permisos if p != PERMISO]
    await rol.save()
    antes = list(rol.permisos)

    assert await migrar_permisos_roles_base() == 1

    rol = await _rol("viewer")
    assert rol.permisos == [*antes, PERMISO]


async def test_es_idempotente_si_ya_lo_tiene():
    await migrar_permisos_roles_base()
    antes = (await _rol("admin_app")).permisos
    assert await migrar_permisos_roles_base() == 0
    assert (await _rol("admin_app")).permisos == antes


async def test_no_toca_rol_personalizado_ni_superadmin():
    custom = await Rol(
        clave=f"custom-{uuid.uuid4().hex[:6]}",
        nombre="Personalizado",
        descripcion="",
        es_sistema=False,
        permisos=["dashboard.ver"],
    ).insert()
    superadmin_antes = (await _rol("superadmin")).permisos

    await migrar_permisos_roles_base()

    assert (await Rol.get(custom.id)).permisos == ["dashboard.ver"]  # type: ignore[union-attr]
    assert (await _rol("superadmin")).permisos == superadmin_antes == ["*"]
    await custom.delete()


async def test_migracion_horas_anade_solo_dos_permisos_y_es_idempotente(monkeypatch):
    ver = "requerimientos.horas_siguiente_anio.ver"
    editar = "requerimientos.horas_siguiente_anio.editar"
    anteriores = [
        "concesion.sintetica", "personas.ver_valores",
        "requerimientos.analista.editar", "asignaciones.editar",
    ]
    admin = SimpleNamespace(
        clave="admin_app", es_sistema=True, permisos=list(anteriores),
        marcar_actualizado=lambda: None, save=AsyncMock(),
    )
    viewer = SimpleNamespace(
        clave="viewer", es_sistema=True, permisos=["personas.ver_valores"], save=AsyncMock(),
    )
    personalizado = SimpleNamespace(permisos=["requerimientos.editar"])
    superadmin = SimpleNamespace(permisos=["*"])

    async def buscar(consulta):
        return {"admin_app": admin, "viewer": viewer}.get(consulta["clave"])

    buscar_mock = AsyncMock(side_effect=buscar)
    monkeypatch.setattr(Rol, "find_one", buscar_mock)
    assert await migrar_permisos_roles_base() == 1
    assert admin.permisos == [*anteriores, ver, editar]
    assert await migrar_permisos_roles_base() == 0
    admin.save.assert_awaited_once()
    viewer.save.assert_not_awaited()
    assert personalizado.permisos == ["requerimientos.editar"]
    assert superadmin.permisos == ["*"]
    assert {llamada.args[0]["clave"] for llamada in buscar_mock.await_args_list} == {
        "admin_app", "viewer",
    }


@pytest.mark.parametrize("es_sistema", [False, True])
async def test_migracion_horas_respeta_roles_personalizados_y_concesiones(
    monkeypatch, es_sistema,
):
    permisos = ["concesion.sintetica"]
    rol = SimpleNamespace(
        clave="admin_app", es_sistema=es_sistema, permisos=list(permisos),
        marcar_actualizado=lambda: None, save=AsyncMock(),
    )

    async def buscar(consulta):
        return rol if consulta["clave"] == "admin_app" else None

    monkeypatch.setattr(Rol, "find_one", AsyncMock(side_effect=buscar))
    await migrar_permisos_roles_base()
    if es_sistema:
        assert rol.permisos[0] == permisos[0]
        assert "requerimientos.horas_siguiente_anio.ver" in rol.permisos
        assert "requerimientos.horas_siguiente_anio.editar" in rol.permisos
        assert "requerimientos.editar" not in rol.permisos
    else:
        assert rol.permisos == permisos
        rol.save.assert_not_awaited()


def test_catalogo_y_roles_base_horas_siguiente_anio():
    especiales = {
        "requerimientos.horas_siguiente_anio.ver",
        "requerimientos.horas_siguiente_anio.editar",
    }
    assert especiales <= set(PERMISOS_CATALOGO)
    roles = {rol["clave"]: rol["permisos"] for rol in ROLES_BASE}
    assert especiales <= set(roles["admin_app"])
    assert "requerimientos.editar" not in roles["admin_app"]
    assert especiales.isdisjoint(roles["viewer"])
    assert roles["superadmin"] == ["*"]


def test_catalogo_y_roles_base_dashboards_y_contratacion():
    nuevos = {"dashboard.analistas.ver", "dashboard.soporte.ver", "personas.contratacion.ver"}
    assert nuevos <= set(PERMISOS_CATALOGO)
    roles = {rol["clave"]: rol["permisos"] for rol in ROLES_BASE}
    assert {"dashboard.analistas.ver", "dashboard.soporte.ver"} <= set(roles["admin_app"])
    assert "personas.contratacion.ver" not in roles["admin_app"]
    assert nuevos <= set(roles["viewer"])


async def test_separacion_permisos_una_sola_vez_y_sin_deshacer_cambios():
    from app.bootstrap import (
        COLECCION_MIGRACIONES,
        MARCADOR_SEPARACION_PERMISOS,
        migrar_separacion_permisos,
    )

    coleccion = Rol.get_pymongo_collection()
    marcadores = coleccion.database[COLECCION_MIGRACIONES]
    await marcadores.delete_one({"_id": MARCADOR_SEPARACION_PERMISOS})
    sufijo = uuid.uuid4().hex[:6]
    a = await Rol(clave=f"t-a-{sufijo}", nombre="A", permisos=[
        "dashboard.ver", "soporte.solicitudes_fabrica.ver", "personas.ver"]).insert()
    b = await Rol(clave=f"t-b-{sufijo}", nombre="B", permisos=["*", "dashboard.ver"]).insert()
    c = await Rol(clave=f"t-c-{sufijo}", nombre="C", permisos=["requerimientos.ver"]).insert()
    try:
        await migrar_separacion_permisos()
        a = await Rol.get(a.id)
        assert {"dashboard.analistas.ver", "dashboard.soporte.ver",
                "personas.contratacion.ver"} <= set(a.permisos)
        assert (await Rol.get(b.id)).permisos == ["*", "dashboard.ver"]
        assert (await Rol.get(c.id)).permisos == ["requerimientos.ver"]
        admin = await _rol("admin_app")
        assert "personas.contratacion.ver" not in admin.permisos

        # El admin desmarca un permiso: una segunda pasada no lo restituye.
        a.permisos = [p for p in a.permisos if p != "dashboard.soporte.ver"]
        await a.save()
        assert await migrar_separacion_permisos() == 0
        assert "dashboard.soporte.ver" not in (await Rol.get(a.id)).permisos
    finally:
        for rol in (a, b, c):
            await rol.delete()


def test_catalogo_y_roles_base_wo_facturadas():
    assert {"soporte.wo_facturadas.ver", "soporte.wo_facturadas.editar"} <= set(PERMISOS_CATALOGO)
    roles = {rol["clave"]: rol["permisos"] for rol in ROLES_BASE}
    assert {"soporte.wo_facturadas.ver", "soporte.wo_facturadas.editar"} <= set(roles["admin_app"])
    assert "soporte.wo_facturadas.ver" in roles["viewer"]
    assert "soporte.wo_facturadas.editar" not in roles["viewer"]
    assert roles["superadmin"] == ["*"]


async def test_separacion_permisos_wo_facturadas_una_sola_vez():
    from app.bootstrap import (
        COLECCION_MIGRACIONES,
        MARCADOR_SEPARACION_WO_FACTURADAS,
        migrar_separacion_permisos_wo_facturadas,
    )

    coleccion = Rol.get_pymongo_collection()
    marcadores = coleccion.database[COLECCION_MIGRACIONES]
    await marcadores.delete_one({"_id": MARCADOR_SEPARACION_WO_FACTURADAS})
    sufijo = uuid.uuid4().hex[:6]
    a = await Rol(clave=f"t-a-{sufijo}", nombre="A", permisos=[
        "soporte.solicitudes_fabrica.ver", "soporte.solicitudes_fabrica.actualizar"]).insert()
    b = await Rol(clave=f"t-b-{sufijo}", nombre="B", permisos=["soporte.solicitudes_fabrica.ver"]
                  ).insert()
    c = await Rol(clave=f"t-c-{sufijo}", nombre="C", permisos=["*"]).insert()
    d = await Rol(clave=f"t-d-{sufijo}", nombre="D", permisos=["requerimientos.ver"]).insert()
    try:
        await migrar_separacion_permisos_wo_facturadas()
        a = await Rol.get(a.id)
        assert {"soporte.wo_facturadas.ver", "soporte.wo_facturadas.editar"} <= set(a.permisos)
        b = await Rol.get(b.id)
        assert "soporte.wo_facturadas.ver" in b.permisos
        assert "soporte.wo_facturadas.editar" not in b.permisos
        assert (await Rol.get(c.id)).permisos == ["*"]
        assert (await Rol.get(d.id)).permisos == ["requerimientos.ver"]

        # El admin desmarca un permiso: una segunda pasada no lo restituye.
        a.permisos = [p for p in a.permisos if p != "soporte.wo_facturadas.editar"]
        await a.save()
        assert await migrar_separacion_permisos_wo_facturadas() == 0
        assert "soporte.wo_facturadas.editar" not in (await Rol.get(a.id)).permisos
    finally:
        for rol in (a, b, c, d):
            await rol.delete()


def test_catalogo_y_roles_base_facturacion():
    nuevos = {
        "facturacion.general.ver",
        "facturacion.general.editar",
        "facturacion.valores_proyecto.ver",
        "facturacion.ans_descontados.ver",
        "facturacion.ans_descontados.editar",
        "facturacion.exportar",
    }
    assert nuevos <= set(PERMISOS_CATALOGO)
    assert "facturacion.ver" not in PERMISOS_CATALOGO
    roles = {rol["clave"]: rol["permisos"] for rol in ROLES_BASE}
    fact_admin = {p for p in roles["admin_app"] if p.startswith("facturacion.")}
    assert fact_admin == {"facturacion.valores_proyecto.ver", "facturacion.ans_descontados.ver"}
    fact_viewer = {p for p in roles["viewer"] if p.startswith("facturacion.")}
    assert [p for p in PERMISOS_CATALOGO if p.startswith("facturacion.")] == [
        "facturacion.general.ver",
        "facturacion.general.editar",
        "facturacion.valores_proyecto.ver",
        "facturacion.ans_descontados.ver",
        "facturacion.ans_descontados.editar",
        "facturacion.exportar",
    ]
    assert fact_viewer == {
        "facturacion.general.ver",
        "facturacion.valores_proyecto.ver",
        "facturacion.ans_descontados.ver",
        "facturacion.exportar",
    }
    assert roles["superadmin"] == ["*"]


async def test_separacion_permisos_facturacion_una_sola_vez():
    from app.bootstrap import (
        COLECCION_MIGRACIONES,
        MARCADOR_SEPARACION_FACTURACION,
        migrar_separacion_permisos_facturacion,
    )

    coleccion = Rol.get_pymongo_collection()
    marcadores = coleccion.database[COLECCION_MIGRACIONES]
    await marcadores.delete_one({"_id": MARCADOR_SEPARACION_FACTURACION})
    sufijo = uuid.uuid4().hex[:6]
    base = ["facturacion.ver", "facturacion.ans_descontados.ver", "admin.configuracion.editar"]
    a = await Rol(clave=f"t-a-{sufijo}", nombre="A", permisos=list(base)).insert()
    # Clave admin_app real del sistema: no se toca el rol de sistema, se simula con otro nombre
    # excluido por clave exacta en la migración.
    admin = await Rol.find_one(Rol.clave == "admin_app")
    admin_previo = list(admin.permisos) if admin else None
    if admin is None:
        admin = await Rol(clave="admin_app", nombre="Admin", permisos=list(base)).insert()
        admin_creado = True
    else:
        admin_creado = False
    admin.permisos = list(base)
    await admin.save()
    b = await Rol(clave=f"t-b-{sufijo}", nombre="B", permisos=["facturacion.ver"]).insert()
    c = await Rol(clave=f"t-c-{sufijo}", nombre="C", permisos=["*"]).insert()
    d = await Rol(clave=f"t-d-{sufijo}", nombre="D", permisos=["requerimientos.ver"]).insert()
    try:
        await migrar_separacion_permisos_facturacion()
        a = await Rol.get(a.id)
        assert {
            "facturacion.general.ver",
            "facturacion.exportar",
            "facturacion.valores_proyecto.ver",
            "facturacion.ans_descontados.editar",
            "facturacion.general.editar",
        } <= set(a.permisos)
        assert "facturacion.ver" not in a.permisos
        admin = await Rol.get(admin.id)
        assert "facturacion.valores_proyecto.ver" in admin.permisos
        assert "facturacion.ans_descontados.ver" in admin.permisos
        for ausente in ("facturacion.general.ver", "facturacion.exportar",
                        "facturacion.ans_descontados.editar", "facturacion.general.editar",
                        "facturacion.ver"):
            assert ausente not in admin.permisos
        b = await Rol.get(b.id)
        assert "facturacion.general.editar" not in b.permisos
        assert set(b.permisos) == {
            "facturacion.general.ver", "facturacion.exportar", "facturacion.valores_proyecto.ver"
        }
        assert (await Rol.get(c.id)).permisos == ["*"]
        assert (await Rol.get(d.id)).permisos == ["requerimientos.ver"]

        # El admin desmarca un permiso: una segunda pasada no lo restituye.
        a.permisos = [p for p in a.permisos if p != "facturacion.exportar"]
        await a.save()
        assert await migrar_separacion_permisos_facturacion() == 0
        assert "facturacion.exportar" not in (await Rol.get(a.id)).permisos
    finally:
        for rol in (a, b, c, d):
            await rol.delete()
        if admin_creado:
            await admin.delete()
        else:
            admin = await Rol.get(admin.id)
            admin.permisos = admin_previo
            await admin.save()
