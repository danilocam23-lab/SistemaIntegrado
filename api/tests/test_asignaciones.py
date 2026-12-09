# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Tests de `/api/asignaciones`: multi-tenant, RBAC, PUT parcial y validación."""
import asyncio
from datetime import datetime

from app.documents.asignacion import Asignacion, Proyecto
from app.documents.categoria import Categoria
from app.documents.persona import Persona
from app.documents.requerimiento import Requerimiento, Solicitud
from app.documents.soporte_solicitud_fabrica import SoporteSolicitudFabrica
from tests.conftest import CONSOLIDADO, headers_con_token

EDITOR = ["asignaciones.ver", "asignaciones.editar"]


async def _escenario(fabrica_aplicacion, fabrica_usuario, permisos=None):
    app = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app.codigo], permisos=permisos or EDITOR)
    persona = await Persona(aplicacion_id=app.codigo, nombre="Ana").insert()
    # Categoria es una colección global (ver api/app/api/categorias.py): en el mundo
    # real SIEMPRE tiene aplicacion_id="global", nunca el código de un squad.
    cat = await Categoria(aplicacion_id="global", nombre="Dev").insert()
    req = await Requerimiento(
        aplicacion_id=app.codigo, codigo_req="REQ-A",
        solicitud=Solicitud(codigo_sc="SC-A"), estado="ABIERTO",
    ).insert()
    return app, headers_con_token(token, app.codigo), persona, cat, req


def _cuerpo(persona, cat, **extra):
    return {"persona_id": str(persona.id), "categoria_id": str(cat.id), **extra}


async def test_listar_put_delete_aislados_por_aplicacion(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    _, h, persona, cat, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    otra = await fabrica_aplicacion()
    ajena = await Asignacion(aplicacion_id=otra.codigo, persona_id="x", categoria_id="y").insert()

    resp = await cliente.get("/api/asignaciones", headers=h)
    assert resp.status_code == 200 and resp.json() == []
    put = await cliente.put(f"/api/asignaciones/{ajena.id}", json=_cuerpo(persona, cat), headers=h)
    assert put.status_code == 404
    assert (await cliente.delete(f"/api/asignaciones/{ajena.id}", headers=h)).status_code == 404
    prio = await cliente.patch(f"/api/asignaciones/{ajena.id}/prioridad", headers=h)
    assert prio.status_code == 404
    mal = await cliente.patch("/api/asignaciones/no-es-id/prioridad", headers=h)
    assert mal.status_code == 404


async def test_prioridad_no_toca_otra_aplicacion(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona, _, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    otra = await fabrica_aplicacion()
    pid = str(persona.id)
    a1 = await Asignacion(
        aplicacion_id=app.codigo, persona_id=pid, categoria_id="c", prioridad=True
    ).insert()
    a2 = await Asignacion(aplicacion_id=app.codigo, persona_id=pid, categoria_id="c").insert()
    ajena = await Asignacion(
        aplicacion_id=otra.codigo, persona_id=pid, categoria_id="c", prioridad=True
    ).insert()

    resp = await cliente.patch(f"/api/asignaciones/{a2.id}/prioridad", headers=h)
    assert resp.status_code == 200 and resp.json()["prioridad"] is True
    assert (await Asignacion.get(a1.id)).prioridad is False
    assert (await Asignacion.get(ajena.id)).prioridad is True


async def test_consolidado_rechaza_escrituras(cliente, fabrica_aplicacion, fabrica_usuario):
    _, _, persona, cat, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    app2 = await fabrica_aplicacion()
    app3 = await fabrica_aplicacion()
    _, token = await fabrica_usuario([app2.codigo, app3.codigo], permisos=EDITOR)
    h = headers_con_token(token, CONSOLIDADO)
    fake = "0" * 24
    cuerpo = _cuerpo(persona, cat)
    assert (await cliente.post("/api/asignaciones", json=cuerpo, headers=h)).status_code == 409
    put = await cliente.put(f"/api/asignaciones/{fake}", json=cuerpo, headers=h)
    assert put.status_code == 409
    assert (await cliente.delete(f"/api/asignaciones/{fake}", headers=h)).status_code == 409
    prio = await cliente.patch(f"/api/asignaciones/{fake}/prioridad", headers=h)
    assert prio.status_code == 409


async def test_solo_lectura_no_escribe(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona, cat, _ = await _escenario(
        fabrica_aplicacion, fabrica_usuario, permisos=["asignaciones.ver"]
    )
    a = await Asignacion(
        aplicacion_id=app.codigo, persona_id=str(persona.id), categoria_id=str(cat.id)
    ).insert()
    cuerpo = _cuerpo(persona, cat)
    assert (await cliente.get("/api/asignaciones", headers=h)).status_code == 200
    assert (await cliente.post("/api/asignaciones", json=cuerpo, headers=h)).status_code == 403
    put = await cliente.put(f"/api/asignaciones/{a.id}", json=cuerpo, headers=h)
    assert put.status_code == 403
    assert (await cliente.delete(f"/api/asignaciones/{a.id}", headers=h)).status_code == 403
    prio = await cliente.patch(f"/api/asignaciones/{a.id}/prioridad", headers=h)
    assert prio.status_code == 403


async def test_put_conserva_prioridad_y_proyectos(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona, cat, req = await _escenario(fabrica_aplicacion, fabrica_usuario)
    a = await Asignacion(
        aplicacion_id=app.codigo,
        persona_id=str(persona.id),
        categoria_id=str(cat.id),
        prioridad=True,
        proyectos=[Proyecto(nombre="P1", requerimiento_id=str(req.id))],
    ).insert()
    resp = await cliente.put(
        f"/api/asignaciones/{a.id}", json=_cuerpo(persona, cat, total_porcentaje=40), headers=h
    )
    assert resp.status_code == 200
    guardada = await Asignacion.get(a.id)
    assert guardada.total_porcentaje == 40
    assert guardada.prioridad is True
    assert [p.nombre for p in guardada.proyectos] == ["P1"]

    resp = await cliente.put(
        f"/api/asignaciones/{a.id}", json=_cuerpo(persona, cat, proyectos=[]), headers=h
    )
    assert resp.status_code == 200
    assert (await Asignacion.get(a.id)).proyectos == []


async def test_validacion_rango_e_ids_ajenos(cliente, fabrica_aplicacion, fabrica_usuario):
    _, h, persona, cat, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    for valor in (-1, 101):
        resp = await cliente.post(
            "/api/asignaciones", json=_cuerpo(persona, cat, total_porcentaje=valor), headers=h
        )
        assert resp.status_code == 422

    otra = await fabrica_aplicacion()
    p_ajena = await Persona(aplicacion_id=otra.codigo, nombre="X").insert()
    r_ajeno = await Requerimiento(
        aplicacion_id=otra.codigo, codigo_req="R-X",
        solicitud=Solicitud(codigo_sc="S-X"), estado="ABIERTO",
    ).insert()
    r = await cliente.post("/api/asignaciones", json=_cuerpo(p_ajena, cat), headers=h)
    assert r.status_code == 404
    cuerpo = _cuerpo(persona, cat, proyectos=[{"nombre": "P", "requerimiento_id": str(r_ajeno.id)}])
    assert (await cliente.post("/api/asignaciones", json=cuerpo, headers=h)).status_code == 404
    mal = {**_cuerpo(persona, cat), "persona_id": "mal"}
    assert (await cliente.post("/api/asignaciones", json=mal, headers=h)).status_code == 422


async def test_persona_cross_squad_no_da_404(cliente, fabrica_aplicacion, fabrica_usuario):
    """Regresión: una persona cuyo `aplicacion_id` pertenece a OTRO squad pero que
    colabora en el squad activo vía `squads` (igual que la ve `GET /personas`) no
    debe fallar con 404 al validarla en asignaciones (crear y editar)."""
    app, h, _, cat, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    otra = await fabrica_aplicacion("CRM")
    cruzada = await Persona(
        aplicacion_id=otra.codigo, nombre="Marleida", squads=[app.nombre]
    ).insert()

    creada = await cliente.post("/api/asignaciones", json=_cuerpo(cruzada, cat), headers=h)
    assert creada.status_code == 201

    editada = await cliente.put(
        f"/api/asignaciones/{creada.json()['_id']}",
        json=_cuerpo(cruzada, cat, total_porcentaje=50),
        headers=h,
    )
    assert editada.status_code == 200


async def test_categoria_global_no_bloquea_crear_ni_editar(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    """Regresión: Categoria es global (aplicacion_id="global"), no por-squad. Antes de
    la corrección, `_validar_referencias` filtraba Categoria por aplicacion_id==ctx.codigo
    y, como ninguna categoría real tiene ese código, SIEMPRE devolvía 404 al crear o
    editar cualquier asignación (incluida la edición del % que reenvía categoria_id
    sin cambios)."""
    app, h, persona, cat, req = await _escenario(fabrica_aplicacion, fabrica_usuario)
    assert cat.aplicacion_id == "global"

    creada = await cliente.post("/api/asignaciones", json=_cuerpo(persona, cat), headers=h)
    assert creada.status_code == 201
    asignacion_id = creada.json()["_id"]

    editada = await cliente.put(
        f"/api/asignaciones/{asignacion_id}",
        json=_cuerpo(persona, cat, total_porcentaje=55),
        headers=h,
    )
    assert editada.status_code == 200
    assert editada.json()["total_porcentaje"] == 55


async def test_duplicado_persona_requerimiento(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona, cat, req = await _escenario(fabrica_aplicacion, fabrica_usuario)
    proy = [{"nombre": "P", "requerimiento_id": str(req.id)}]
    r1 = await cliente.post(
        "/api/asignaciones", json=_cuerpo(persona, cat, proyectos=proy), headers=h
    )
    assert r1.status_code == 201
    r2 = await cliente.post(
        "/api/asignaciones", json=_cuerpo(persona, cat, proyectos=proy), headers=h
    )
    assert r2.status_code == 409

    # Mover en PUT un requerimiento a otra asignación de la misma persona también choca.
    otra = await Asignacion(
        aplicacion_id=app.codigo, persona_id=str(persona.id), categoria_id=str(cat.id)
    ).insert()
    resp = await cliente.put(
        f"/api/asignaciones/{otra.id}", json=_cuerpo(persona, cat, proyectos=proy), headers=h
    )
    assert resp.status_code == 409


async def test_wo_por_persona_permiso_y_nulos(cliente, fabrica_aplicacion, fabrica_usuario):
    app = await fabrica_aplicacion()
    _, sin = await fabrica_usuario([app.codigo], permisos=[])
    _, con = await fabrica_usuario([app.codigo], permisos=["asignaciones.ver"])
    datos = [
        {"Work Order ID": "W1", "Assigned To": "Ana", "Status WO": "Abierta"},
        {"Work Order ID": "W2", "Assigned To": None, "Status WO": "Abierta"},
        {"Work Order ID": "W3", "Assigned To": "Ana", "Status WO": "Cerrado"},
        {"Work Order ID": "W4", "Assigned To": "Ana", "Status WO": None},
    ]
    docs = [
        {"aplicacion_id": app.codigo, "fila_origen": i + 1, "lider": "L", "squad": "S", "datos": d}
        for i, d in enumerate(datos)
    ]
    await SoporteSolicitudFabrica.get_pymongo_collection().insert_many(docs)
    url = "/api/soporte/solicitudes-fabrica/wo-por-persona"
    assert (await cliente.get(url, headers=headers_con_token(sin, app.codigo))).status_code == 403
    resp = await cliente.get(url, headers=headers_con_token(con, app.codigo))
    assert resp.status_code == 200
    assert sorted(w["wo_id"] for w in resp.json()) == ["W1", "W4"]


# --- Tope del 100% en requerimientos activos --------------------------------------------------
ACTIVO = "ESTIMACION APROBADA ENTREGA PENDIENTE"


async def _req_estado(app, codigo, estado):
    return await Requerimiento(
        aplicacion_id=app.codigo, codigo_req=codigo,
        solicitud=Solicitud(codigo_sc="SC-" + codigo), estado=estado,
    ).insert()


async def test_tope_100_bloquea_al_subir(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona, cat, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    r1 = await _req_estado(app, "R1", ACTIVO)
    r2 = await _req_estado(app, "R2", ACTIVO)
    cuerpo = _cuerpo(persona, cat, total_porcentaje=70,
                     proyectos=[{"nombre": "P", "requerimiento_id": str(r1.id)}])
    assert (await cliente.post("/api/asignaciones", json=cuerpo, headers=h)).status_code == 201
    cuerpo2 = _cuerpo(persona, cat, total_porcentaje=40,
                      proyectos=[{"nombre": "P", "requerimiento_id": str(r2.id)}])
    resp = await cliente.post("/api/asignaciones", json=cuerpo2, headers=h)
    assert resp.status_code == 409 and "110%" in resp.json()["detail"]
    cuerpo2["total_porcentaje"] = 30
    assert (await cliente.post("/api/asignaciones", json=cuerpo2, headers=h)).status_code == 201


async def test_tope_permite_bajar_a_quien_ya_esta_pasado(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    app, h, persona, cat, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    r1 = await _req_estado(app, "R1", ACTIVO)
    r2 = await _req_estado(app, "R2", ACTIVO)
    pid, cid = str(persona.id), str(cat.id)
    a1 = await Asignacion(
        aplicacion_id=app.codigo, persona_id=pid, categoria_id=cid, total_porcentaje=80,
        proyectos=[Proyecto(nombre="P", requerimiento_id=str(r1.id))],
    ).insert()
    await Asignacion(
        aplicacion_id=app.codigo, persona_id=pid, categoria_id=cid, total_porcentaje=60,
        proyectos=[Proyecto(nombre="P", requerimiento_id=str(r2.id))],
    ).insert()  # ya suma 140%
    bajar = await cliente.put(
        f"/api/asignaciones/{a1.id}", json=_cuerpo(persona, cat, total_porcentaje=70), headers=h
    )
    assert bajar.status_code == 200
    subir = await cliente.put(
        f"/api/asignaciones/{a1.id}", json=_cuerpo(persona, cat, total_porcentaje=90), headers=h
    )
    assert subir.status_code == 409


async def test_tope_no_aplica_a_requerimiento_no_activo(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    app, h, persona, cat, req = await _escenario(fabrica_aplicacion, fabrica_usuario)
    activo = await _req_estado(app, "R1", ACTIVO)
    await Asignacion(
        aplicacion_id=app.codigo, persona_id=str(persona.id), categoria_id=str(cat.id),
        total_porcentaje=90, proyectos=[Proyecto(nombre="P", requerimiento_id=str(activo.id))],
    ).insert()
    cuerpo = _cuerpo(persona, cat, total_porcentaje=50,
                     proyectos=[{"nombre": "P", "requerimiento_id": str(req.id)}])  # ABIERTO
    assert (await cliente.post("/api/asignaciones", json=cuerpo, headers=h)).status_code == 201


async def test_put_fecha_inicio_null_limpia_y_omitida_conserva(
    cliente, fabrica_aplicacion, fabrica_usuario
):
    app, h, persona, cat, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    a = await Asignacion(
        aplicacion_id=app.codigo, persona_id=str(persona.id), categoria_id=str(cat.id),
        fecha_inicio=datetime(2099, 3, 16),
    ).insert()
    omitida = await cliente.put(
        f"/api/asignaciones/{a.id}", json=_cuerpo(persona, cat, total_porcentaje=10), headers=h
    )
    assert omitida.status_code == 200
    assert (await Asignacion.get(a.id)).fecha_inicio == datetime(2099, 3, 16)
    nula = await cliente.put(
        f"/api/asignaciones/{a.id}", json=_cuerpo(persona, cat, fecha_inicio=None), headers=h
    )
    assert nula.status_code == 200
    assert (await Asignacion.get(a.id)).fecha_inicio is None


async def test_tope_concurrente_no_supera_100(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona, cat, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    r1 = await _req_estado(app, "R1", ACTIVO)
    r2 = await _req_estado(app, "R2", ACTIVO)

    def cuerpo(req):
        return _cuerpo(persona, cat, total_porcentaje=60,
                       proyectos=[{"nombre": "P", "requerimiento_id": str(req.id)}])

    resps = await asyncio.gather(
        cliente.post("/api/asignaciones", json=cuerpo(r1), headers=h),
        cliente.post("/api/asignaciones", json=cuerpo(r2), headers=h),
    )
    assert sorted(r.status_code for r in resps) == [201, 409]
    total = sum(a.total_porcentaje for a in await Asignacion.find(
        {"aplicacion_id": app.codigo, "persona_id": str(persona.id)}).to_list())
    assert total == 60


async def test_tope_con_cambio_de_persona_en_put(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona, cat, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    destino = await Persona(aplicacion_id=app.codigo, nombre="Beto").insert()
    vacia = await Persona(aplicacion_id=app.codigo, nombre="Carla").insert()
    r1 = await _req_estado(app, "R1", ACTIVO)
    r2 = await _req_estado(app, "R2", ACTIVO)
    cid = str(cat.id)
    await Asignacion(
        aplicacion_id=app.codigo, persona_id=str(destino.id), categoria_id=cid,
        total_porcentaje=80, proyectos=[Proyecto(nombre="P", requerimiento_id=str(r1.id))],
    ).insert()
    movible = await Asignacion(
        aplicacion_id=app.codigo, persona_id=str(persona.id), categoria_id=cid,
        total_porcentaje=30, proyectos=[Proyecto(nombre="P", requerimiento_id=str(r2.id))],
    ).insert()
    url = f"/api/asignaciones/{movible.id}"
    # Pasar a Beto (80%) lo llevaría a 110%.
    resp = await cliente.put(url, json=_cuerpo(destino, cat), headers=h)
    assert resp.status_code == 409 and "110%" in resp.json()["detail"]
    assert (await Asignacion.get(movible.id)).persona_id == str(persona.id)
    # Pasar a una persona sin carga sí se permite.
    resp = await cliente.put(url, json=_cuerpo(vacia, cat), headers=h)
    assert resp.status_code == 200
    assert (await Asignacion.get(movible.id)).persona_id == str(vacia.id)


async def test_tope_ignora_control_de_cambios(cliente, fabrica_aplicacion, fabrica_usuario):
    app, h, persona, cat, _ = await _escenario(fabrica_aplicacion, fabrica_usuario)
    cc = await _req_estado(app, "R-CC", "CONTROL DE CAMBIOS")
    activo = await _req_estado(app, "R-AC", ACTIVO)
    await Asignacion(
        aplicacion_id=app.codigo, persona_id=str(persona.id), categoria_id=str(cat.id),
        total_porcentaje=90, proyectos=[Proyecto(nombre="P", requerimiento_id=str(cc.id))],
    ).insert()
    # Control de cambios no suma al tope: 90 (CC) + 80 (activo) no excede.
    cuerpo = _cuerpo(persona, cat, total_porcentaje=80,
                     proyectos=[{"nombre": "P", "requerimiento_id": str(activo.id)}])
    assert (await cliente.post("/api/asignaciones", json=cuerpo, headers=h)).status_code == 201
    # Y una asignación nueva en control de cambios tampoco se valida contra el tope.
    cc2 = await _req_estado(app, "R-CC2", "CONTROL DE CAMBIOS")
    cuerpo = _cuerpo(persona, cat, total_porcentaje=100,
                     proyectos=[{"nombre": "P", "requerimiento_id": str(cc2.id)}])
    assert (await cliente.post("/api/asignaciones", json=cuerpo, headers=h)).status_code == 201
