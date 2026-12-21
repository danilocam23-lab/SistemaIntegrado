# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Tests de `/api/personas`: valores bajo permiso, PUT parcial, multi-tenant,
duplicados/deduplicación aislados, correo único e impacto de eliminación."""
from app.documents.asignacion import Asignacion
from app.documents.capacidad import Capacidad
from app.documents.membresia import Membresia
from app.documents.persona import Persona
from tests.conftest import CONSOLIDADO, headers_con_token

BASE = ["personas.ver", "personas.crear", "personas.editar", "personas.eliminar"]
CON_VALORES = [*BASE, "personas.ver_valores"]


async def _escenario(fabrica_aplicacion, fabrica_usuario, permisos):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=permisos)
    return app, headers_con_token(token, app.codigo)


async def test_sin_ver_valores_no_recibe_valores(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h = await _escenario(fabrica_aplicacion, fabrica_usuario, ["personas.ver"])
    p = await Persona(
        aplicacion_id=app.codigo, nombre="Ana", valor_persona=100, valor_perifericos=5
    ).insert()
    lista = (await cliente.get("/api/personas", headers=h)).json()
    assert len(lista) == 1 and lista[0]["nombre"] == "Ana"
    assert "valor_persona" not in lista[0] and "valor_perifericos" not in lista[0]
    uno = (await cliente.get(f"/api/personas/{p.id}", headers=h)).json()
    assert "valor_persona" not in uno and "valor_perifericos" not in uno

    _, token = await fabrica_usuario([app.codigo], permisos=CON_VALORES)
    h2 = headers_con_token(token, app.codigo)
    lista = (await cliente.get("/api/personas", headers=h2)).json()
    assert lista[0]["valor_persona"] == 100 and lista[0]["valor_perifericos"] == 5


async def test_escribir_valores_exige_permiso(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h = await _escenario(fabrica_aplicacion, fabrica_usuario, BASE)
    cuerpo = {"nombre": "Beto", "valor_persona": 999, "valor_perifericos": 9}
    resp = await cliente.post("/api/personas", json=cuerpo, headers=h)
    assert resp.status_code == 201
    assert "valor_persona" not in resp.json()
    creada = await Persona.get(resp.json()["_id"])
    assert creada.valor_persona == 0 and creada.valor_perifericos == 0

    existente = await Persona(
        aplicacion_id=app.codigo, nombre="Cris", valor_persona=50, valor_perifericos=2
    ).insert()
    put = await cliente.put(
        f"/api/personas/{existente.id}", json={"nombre": "Cris", "valor_persona": 1}, headers=h
    )
    assert put.status_code == 200
    recargada = await Persona.get(existente.id)
    assert recargada.valor_persona == 50 and recargada.valor_perifericos == 2

    _, token = await fabrica_usuario([app.codigo], permisos=CON_VALORES)
    h2 = headers_con_token(token, app.codigo)
    put = await cliente.put(
        f"/api/personas/{existente.id}", json={"nombre": "Cris", "valor_persona": 77}, headers=h2
    )
    assert put.status_code == 200 and put.json()["valor_persona"] == 77
    recargada = await Persona.get(existente.id)
    assert recargada.valor_persona == 77 and recargada.valor_perifericos == 2


async def test_put_parcial_conserva_campos(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h = await _escenario(fabrica_aplicacion, fabrica_usuario, CON_VALORES)
    p = await Persona(
        aplicacion_id=app.codigo, nombre="Dora", email="dora@x.com", squads=["Alfa", "Beta"],
        es_lider_tecnico=True, permite_sobrecarga=True, usuario_id="u1",
        valor_persona=10, valor_perifericos=3,
    ).insert()
    resp = await cliente.put(f"/api/personas/{p.id}", json={"nombre": "Dora M"}, headers=h)
    assert resp.status_code == 200
    r = await Persona.get(p.id)
    assert r.nombre == "Dora M" and r.email == "dora@x.com"
    assert r.squads == ["Alfa", "Beta"] and r.usuario_id == "u1"
    assert r.es_lider_tecnico is True and r.permite_sobrecarga is True
    assert r.valor_persona == 10 and r.valor_perifericos == 3
    assert r.aplicacion_id == app.codigo and "aplicacion_movida" not in resp.json()


async def test_put_no_mueve_a_app_sin_acceso(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h = await _escenario(fabrica_aplicacion, fabrica_usuario, BASE)
    ajena = await fabrica_aplicacion()
    p = await Persona(aplicacion_id=app.codigo, nombre="Eli", squads=["X"]).insert()
    resp = await cliente.put(
        f"/api/personas/{p.id}", json={"nombre": "Eli", "squads": [ajena.nombre]}, headers=h
    )
    assert resp.status_code == 403
    assert (await Persona.get(p.id)).aplicacion_id == app.codigo


async def test_put_squads_ya_no_mueve_la_aplicacion(cliente, fabrica_aplicacion, fabrica_usuario):
    app = await fabrica_aplicacion()
    otra = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo, otra.codigo], permisos=BASE)
    h = headers_con_token(token, app.codigo)
    p = await Persona(aplicacion_id=app.codigo, nombre="Fer", squads=["X"]).insert()
    resp = await cliente.put(
        f"/api/personas/{p.id}", json={"nombre": "Fer", "squads": [otra.nombre]}, headers=h
    )
    assert resp.status_code == 200
    # ADR-0010: el orden de `squads` ya no decide la aplicación dueña
    assert "aplicacion_movida" not in resp.json()
    assert (await Persona.get(p.id)).aplicacion_id == app.codigo


async def test_put_delete_no_tocan_persona_ajena(cliente, fabrica_aplicacion, fabrica_usuario):
    _, h = await _escenario(fabrica_aplicacion, fabrica_usuario, BASE)
    otra = await fabrica_aplicacion()
    ajena = await Persona(aplicacion_id=otra.codigo, nombre="Gus").insert()
    put = await cliente.put(f"/api/personas/{ajena.id}", json={"nombre": "Z"}, headers=h)
    assert put.status_code == 404
    assert (await cliente.delete(f"/api/personas/{ajena.id}", headers=h)).status_code == 404
    assert (await cliente.get(f"/api/personas/{ajena.id}/impacto", headers=h)).status_code == 404


async def test_get_id_mal_formado_es_404(cliente, fabrica_aplicacion, fabrica_usuario):
    _, h = await _escenario(fabrica_aplicacion, fabrica_usuario, BASE)
    assert (await cliente.get("/api/personas/no-es-id", headers=h)).status_code == 404


async def test_deduplicar_e_impacto_persona_ajena_404(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    app, h = await _escenario(fabrica_aplicacion, fabrica_usuario, [*BASE, "admin.acceso"])
    otra = await fabrica_aplicacion()
    propia = await Persona(aplicacion_id=app.codigo, nombre="Pía").insert()
    ajena = await Persona(aplicacion_id=otra.codigo, nombre="Pía").insert()
    r = await cliente.post(
        "/api/personas/deduplicar",
        json={"fusiones": [{"ganador_id": str(propia.id), "perdedor_ids": [str(ajena.id)]}]},
        headers=h,
    )
    assert r.status_code == 404
    assert await Persona.get(ajena.id) is not None
    assert (await cliente.get(f"/api/personas/{ajena.id}/impacto", headers=h)).status_code == 404


async def test_correo_unico_global_put(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h = await _escenario(fabrica_aplicacion, fabrica_usuario, BASE)
    otra = await fabrica_aplicacion()
    await Persona(aplicacion_id=otra.codigo, nombre="Otro", email="h@x.com").insert()
    p1 = await Persona(aplicacion_id=app.codigo, nombre="Ivo", email="i@x.com").insert()
    for correo in ("h@x.com", "  H@X.COM "):
        put = await cliente.put(
            f"/api/personas/{p1.id}", json={"nombre": "Ivo", "email": correo}, headers=h
        )
        assert put.status_code == 409
        assert "Otro" in put.json()["detail"]
    # Reenviar su propio correo no choca consigo misma
    mismo = await cliente.put(
        f"/api/personas/{p1.id}", json={"nombre": "Ivo", "email": "I@x.com"}, headers=h
    )
    assert mismo.status_code == 200


async def test_alta_con_correo_existente_agrega_squad(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    app, h = await _escenario(fabrica_aplicacion, fabrica_usuario, BASE)
    otra = await fabrica_aplicacion()
    previa = await Persona(
        aplicacion_id=otra.codigo, nombre="Hana", email="hana@x.com", valor_persona=7
    ).insert()
    await Membresia(
        aplicacion_id=otra.codigo, persona_id=str(previa.id), squad_id=otra.codigo
    ).insert()
    total = await Persona.find({}).count()

    resp = await cliente.post(
        "/api/personas", json={"nombre": "Otra Hana", "email": "  HANA@x.com "}, headers=h
    )
    assert resp.status_code == 200
    cuerpo = resp.json()
    assert cuerpo["existente"] is True and cuerpo["_id"] == str(previa.id)
    assert cuerpo["squads_agregados"] == [app.nombre] and cuerpo["squads_ya_tenia"] == []
    assert await Persona.find({}).count() == total
    recargada = await Persona.get(previa.id)
    assert recargada.nombre == "Hana" and recargada.valor_persona == 7
    assert await Membresia.find(
        {"persona_id": str(previa.id), "squad_id": app.codigo}
    ).count() == 1

    # Repetir: ya la tiene, sin error de solape ni membresía nueva
    otra_vez = await cliente.post(
        "/api/personas", json={"nombre": "Hana", "email": "hana@x.com"}, headers=h
    )
    assert otra_vez.status_code == 200
    assert otra_vez.json()["squads_agregados"] == []
    assert otra_vez.json()["squads_ya_tenia"] == [app.nombre]
    assert await Membresia.find(
        {"persona_id": str(previa.id), "squad_id": app.codigo}
    ).count() == 1


async def test_alta_correo_de_persona_inactiva_409(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h = await _escenario(fabrica_aplicacion, fabrica_usuario, BASE)
    await Persona(
        aplicacion_id=app.codigo, nombre="Inactiva", email="in@x.com", activo=False
    ).insert()
    resp = await cliente.post(
        "/api/personas", json={"nombre": "Nueva", "email": "IN@x.com"}, headers=h
    )
    assert resp.status_code == 409
    assert "Inactiva" in resp.json()["detail"] and "inactiva" in resp.json()["detail"]


async def test_alta_nueva_responde_201_existente_false(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    _, h = await _escenario(fabrica_aplicacion, fabrica_usuario, BASE)
    resp = await cliente.post(
        "/api/personas", json={"nombre": "Nuevo", "email": "n@x.com"}, headers=h
    )
    assert resp.status_code == 201 and resp.json()["existente"] is False


async def test_consolidado_alta_exige_app_y_valida_acceso(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    app1 = await fabrica_aplicacion()
    app2 = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app1.codigo, app2.codigo], permisos=BASE)
    h = headers_con_token(token, CONSOLIDADO)
    assert (await cliente.post("/api/personas", json={"nombre": "J"}, headers=h)).status_code == 400
    ok = await cliente.post(
        "/api/personas", json={"nombre": "J", "aplicacion_id": app2.codigo}, headers=h
    )
    assert ok.status_code == 201
    ajena = await fabrica_aplicacion()
    mal = await cliente.post(
        "/api/personas", json={"nombre": "K", "aplicacion_id": ajena.codigo}, headers=h
    )
    assert mal.status_code == 403


async def test_duplicados_y_deduplicar_aislados(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h = await _escenario(
        fabrica_aplicacion, fabrica_usuario, [*BASE, "admin.acceso"]
    )
    otra = await fabrica_aplicacion()
    a = await Persona(aplicacion_id=app.codigo, nombre="Luz Díaz", email="l@x.com").insert()
    b = await Persona(aplicacion_id=app.codigo, nombre="luz diaz").insert()
    # Duplicado en otra aplicación (inaccesible) con el mismo nombre
    ajena1 = await Persona(aplicacion_id=otra.codigo, nombre="Mia").insert()
    ajena2 = await Persona(aplicacion_id=otra.codigo, nombre="mia").insert()

    grupos = (await cliente.get("/api/personas/duplicados", headers=h)).json()
    assert [g["nombre"] for g in grupos] == ["Luz Díaz"]
    assert grupos[0]["total"] == 2

    pag = await cliente.get("/api/personas/duplicados?limite=1&omitir=1", headers=h)
    assert pag.status_code == 200 and pag.json() == []

    mal = await cliente.post(
        "/api/personas/deduplicar",
        json={"fusiones": [{"ganador_id": str(a.id), "perdedor_ids": [str(ajena1.id)]}]},
        headers=h,
    )
    assert mal.status_code == 404
    mal = await cliente.post(
        "/api/personas/deduplicar",
        json={"fusiones": [{"ganador_id": str(ajena1.id), "perdedor_ids": [str(ajena2.id)]}]},
        headers=h,
    )
    assert mal.status_code == 404
    assert await Persona.get(ajena1.id) and await Persona.get(ajena2.id)

    ok = await cliente.post(
        "/api/personas/deduplicar",
        json={"fusiones": [{"ganador_id": str(a.id), "perdedor_ids": [str(b.id)]}]},
        headers=h,
    )
    assert ok.status_code == 200 and ok.json()["fusionados"] == 1
    assert await Persona.get(b.id) is None


async def test_duplicados_por_correo_nombre_y_mixto(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    app, h = await _escenario(fabrica_aplicacion, fabrica_usuario, [*BASE, "admin.acceso"])
    c = app.codigo
    # Mismo correo, nombre y rol distintos -> motivo "correo"
    await Persona(
        aplicacion_id=c, nombre="Jhordy Barrerra", rol_operativo="DEV", email="J@x.com "
    ).insert()
    await Persona(
        aplicacion_id=c, nombre="Jhordy Said Barrera", rol_operativo="SCRUM", email="j@x.com"
    ).insert()
    # Mismo nombre y rol, sin correo -> motivo "nombre"
    await Persona(aplicacion_id=c, nombre="Pepe", rol_operativo="DEV").insert()
    await Persona(aplicacion_id=c, nombre="pepe", rol_operativo="dev").insert()
    # Mixto: A~B por nombre, B~C por correo -> un solo grupo de 3
    await Persona(aplicacion_id=c, nombre="Ana Ruiz", rol_operativo="DEV").insert()
    await Persona(
        aplicacion_id=c, nombre="ana ruiz", rol_operativo="DEV", email="ana@x.com"
    ).insert()
    await Persona(
        aplicacion_id=c, nombre="Ana R.", rol_operativo="QA", email="ANA@x.com"
    ).insert()
    # Correos vacios o en blanco no agrupan
    await Persona(aplicacion_id=c, nombre="Sin1", rol_operativo="DEV", email="").insert()
    await Persona(aplicacion_id=c, nombre="Sin2", rol_operativo="QA", email="  ").insert()
    await Persona(aplicacion_id=c, nombre="Sin3", rol_operativo="QA").insert()

    grupos = (await cliente.get("/api/personas/duplicados", headers=h)).json()
    por_motivo = {g["motivo"]: g for g in grupos}
    assert len(grupos) == 3
    assert por_motivo["correo"]["total"] == 2 and por_motivo["correo"]["email"] == "j@x.com"
    assert por_motivo["nombre"]["total"] == 2 and por_motivo["nombre"]["email"] is None
    mixto = por_motivo["nombre y correo"]
    assert mixto["total"] == 3 and mixto["email"] == "ana@x.com"
    assert mixto["rol"] in {"DEV", "QA"}


async def test_deduplicar_admite_consolidado_acotado(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    app1 = await fabrica_aplicacion()
    app2 = await fabrica_aplicacion()
    ajena = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app1.codigo, app2.codigo], permisos=["admin.acceso"])
    h = headers_con_token(token, CONSOLIDADO)
    a = await Persona(aplicacion_id=app1.codigo, nombre="Rut").insert()
    b = await Persona(aplicacion_id=app2.codigo, nombre="rut").insert()
    x = await Persona(aplicacion_id=ajena.codigo, nombre="Rut").insert()
    vacio = await cliente.post("/api/personas/deduplicar", json={"fusiones": []}, headers=h)
    assert vacio.status_code == 200
    mal = await cliente.post(
        "/api/personas/deduplicar",
        json={"fusiones": [{"ganador_id": str(a.id), "perdedor_ids": [str(x.id)]}]},
        headers=h,
    )
    assert mal.status_code == 404
    ok = await cliente.post(
        "/api/personas/deduplicar",
        json={"fusiones": [{"ganador_id": str(a.id), "perdedor_ids": [str(b.id)]}]},
        headers=h,
    )
    assert ok.status_code == 200 and ok.json()["fusionados"] == 1
    assert await Persona.get(b.id) is None


async def test_impacto_eliminacion_y_delete(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h = await _escenario(fabrica_aplicacion, fabrica_usuario, BASE)
    p = await Persona(aplicacion_id=app.codigo, nombre="Nico").insert()
    pid = str(p.id)
    await Asignacion(aplicacion_id=app.codigo, persona_id=pid, categoria_id="c").insert()
    await Asignacion(aplicacion_id=app.codigo, persona_id=pid, categoria_id="d").insert()
    await Capacidad(
        aplicacion_id=app.codigo, scope="persona", persona_id=pid, mes="2026-01"
    ).insert()

    resp = await cliente.get(f"/api/personas/{pid}/impacto", headers=h)
    assert resp.status_code == 200
    datos = resp.json()
    assert datos["cascada"] == {"asignaciones": 2, "capacidades": 1}
    assert datos["referencias"] == {"requerimientos": 0, "squads": 0}
    assert datos["eliminable"] is True

    # Sin permiso de eliminar no hay impacto
    _, token = await fabrica_usuario([app.codigo], permisos=["personas.ver"])
    h2 = headers_con_token(token, app.codigo)
    assert (await cliente.get(f"/api/personas/{pid}/impacto", headers=h2)).status_code == 403

    assert (await cliente.delete(f"/api/personas/{pid}", headers=h)).status_code == 204
    assert await Persona.get(p.id) is None
    assert await Asignacion.find(Asignacion.persona_id == pid).count() == 0
