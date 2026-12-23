# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Inicialización de datos al primer arranque: aplicación inicial y superadmin."""
import logging
from datetime import UTC, datetime
from decimal import Decimal
from uuid import uuid4

from bson import Decimal128

from app.config import get_settings
from app.documents.aplicacion import Aplicacion
from app.documents.configuracion import Configuracion
from app.documents.enums import RolUsuario
from app.documents.requerimiento import Requerimiento
from app.documents.rol import Rol
from app.documents.usuario import Usuario
from app.security.hashing import hash_password
from app.security.rbac import ROLES_BASE, normalizar_permisos
from app.services.provision_aplicacion import provisionar_aplicacion

_log = logging.getLogger("bootstrap")
ROLES_OBSOLETOS = ("editor", "soporte_ans_editor")
# Permisos nuevos a conceder a roles de sistema que ya existen en la BD. Se limita a lo
# listado (no se sincroniza todo rbac.py para no pisar ajustes hechos por el admin).
MIGRACION_PERMISOS: dict[str, tuple[str, ...]] = {
    "admin_app": (
        "personas.ver_valores",
        "requerimientos.analista.editar",
        "asignaciones.editar",
        "requerimientos.horas_siguiente_anio.ver",
        "requerimientos.horas_siguiente_anio.editar",
        "dashboard.desarrolladores.ver",
        "soporte.wo_reemplazos.ver",
        "soporte.wo_reemplazos.editar",
    ),
    "viewer": (
        "personas.ver_valores",
        "dashboard.desarrolladores.ver",
        "soporte.wo_reemplazos.ver",
    ),
}

# Migración de UNA SOLA VEZ (con marcador persistente) de los permisos que se separaron de otros
# existentes: (permiso de origen, permiso nuevo, claves de rol excluidas). Alcanza también a roles
# personalizados. A diferencia de ``MIGRACION_PERMISOS`` no se reaplica en cada arranque, para no
# deshacer lo que el admin desmarque después en la UI.
MARCADOR_SEPARACION_PERMISOS = "separacion_permisos_dashboards_contratacion_v1"
COLECCION_MIGRACIONES = "migraciones_sistema"
SEPARACION_PERMISOS: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("dashboard.ver", "dashboard.analistas.ver", ()),
    ("soporte.solicitudes_fabrica.ver", "dashboard.soporte.ver", ()),
    ("personas.ver", "personas.contratacion.ver", ("admin_app",)),
)

# Segunda separación (misma mecánica, marcador propio): la vista "WO facturadas" de Soporte.
MARCADOR_SEPARACION_WO_FACTURADAS = "separacion_permisos_wo_facturadas_v1"
SEPARACION_PERMISOS_WO_FACTURADAS: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("soporte.solicitudes_fabrica.ver", "soporte.wo_facturadas.ver", ()),
    ("soporte.solicitudes_fabrica.actualizar", "soporte.wo_facturadas.editar", ()),
)

# Tercera separación: ``facturacion.ver`` se divide por vista (General fábrica, Valores de
# proyecto, exportar a Excel y edición de ANS descontados). Cada paso es (filtro de roles,
# permiso a añadir);
# el último paso retira el permiso obsoleto. Misma mecánica de un solo uso con marcador propio.
MARCADOR_SEPARACION_FACTURACION = "separacion_permisos_facturacion_v1"
PERMISO_FACTURACION_OBSOLETO = "facturacion.ver"
PASOS_SEPARACION_FACTURACION: tuple[tuple[dict, str], ...] = (
    (
        {"permisos": {"$all": ["facturacion.ver"], "$nin": ["*", "facturacion.general.ver"]},
         "clave": {"$ne": "admin_app"}},
        "facturacion.general.ver",
    ),
    (
        {"permisos": {"$all": ["facturacion.ver"], "$nin": ["*", "facturacion.exportar"]},
         "clave": {"$ne": "admin_app"}},
        "facturacion.exportar",
    ),
    (
        {
            "permisos": {
                "$all": ["facturacion.ver"],
                "$nin": ["*", "facturacion.valores_proyecto.ver"],
            }
        },
        "facturacion.valores_proyecto.ver",
    ),
    (
        {
            "permisos": {
                "$all": ["admin.configuracion.editar", "facturacion.ver"],
                "$nin": ["*", "facturacion.general.editar"],
            },
            "clave": {"$ne": "admin_app"},
        },
        "facturacion.general.editar",
    ),
    (
        {
            "permisos": {
                "$all": ["admin.configuracion.editar", "facturacion.ans_descontados.ver"],
                "$nin": ["*", "facturacion.ans_descontados.editar"],
            },
            "clave": {"$ne": "admin_app"},
        },
        "facturacion.ans_descontados.editar",
    ),
)


async def _asegurar_roles_base() -> dict[str, Rol]:
    roles: dict[str, Rol] = {}
    for cfg in ROLES_BASE:
        rol = await Rol.find_one(Rol.clave == cfg["clave"])
        if rol is None:
            rol = await Rol(
                clave=cfg["clave"],
                nombre=cfg["nombre"],
                descripcion=cfg["descripcion"],
                es_sistema=cfg["es_sistema"],
                permisos=normalizar_permisos(cfg["permisos"]),
            ).insert()
            _log.info("Rol base creado: %s", rol.clave)
        else:
            _log.info("Rol base ya existe (sin modificar): %s", rol.clave)
        roles[rol.clave] = rol
    return roles


async def migrar_permisos_roles_base() -> int:
    """Concede a roles de sistema ya existentes los permisos nuevos de ``MIGRACION_PERMISOS``.

    Solo añade al final de la lista (nunca quita ni reordena), solo toca roles con
    ``es_sistema`` y clave listada (nunca superadmin ni roles personalizados) y es
    idempotente. Nunca interrumpe el arranque. Devuelve cuántos roles actualizó.
    """
    actualizados = 0
    try:
        for clave, nuevos in MIGRACION_PERMISOS.items():
            rol = await Rol.find_one(Rol.clave == clave)
            if rol is None or not rol.es_sistema:
                continue
            faltan = [p for p in nuevos if p not in rol.permisos]
            if not faltan:
                continue
            rol.permisos = [*rol.permisos, *faltan]
            rol.marcar_actualizado()
            await rol.save()
            actualizados += 1
            _log.info("Rol %s: permisos añadidos por migración: %s", clave, faltan)
    except Exception:
        _log.exception("Falló la migración de permisos de roles base (se ignora)")
    _log.info("Migración de permisos de roles base: %d rol(es) actualizado(s)", actualizados)
    return actualizados


async def _aplicar_separacion_permisos(
    marcador: str, separaciones: tuple[tuple[str, str, tuple[str, ...]], ...]
) -> int:
    """Aplica, una sola vez por ``marcador``, una lista de separaciones de permisos.

    Detalle de las reglas de dashboards y contratación (``migrar_separacion_permisos``):

    Quien tenía ``dashboard.ver`` recibe ``dashboard.analistas.ver``; quien tenía
    ``soporte.solicitudes_fabrica.ver`` recibe ``dashboard.soporte.ver``; quien tenía
    ``personas.ver`` (salvo ``admin_app``) recibe ``personas.contratacion.ver``. Incluye roles
    personalizados y omite los que tienen ``"*"``. Usa ``$addToSet`` (atómico, sin pisar cambios
    concurrentes). El marcador vive en una colección propia (no en ``Configuracion``, que se lista
    en pantalla) y solo se escribe si todo terminó bien, así que es reintentable. Nunca
    interrumpe el arranque. Devuelve cuántos roles modificó.
    """
    modificados = 0
    try:
        coleccion = Rol.get_pymongo_collection()
        marcadores = coleccion.database[COLECCION_MIGRACIONES]
        if await marcadores.find_one({"_id": marcador}) is not None:
            return 0
        for origen, nuevo, excluidos in separaciones:
            filtro: dict = {"permisos": {"$all": [origen], "$nin": ["*", nuevo]}}
            if excluidos:
                filtro["clave"] = {"$nin": list(excluidos)}
            resultado = await coleccion.update_many(filtro, {"$addToSet": {"permisos": nuevo}})
            modificados += resultado.modified_count
            _log.info("Separación de permisos: %s -> %s en %d rol(es)", origen, nuevo,
                      resultado.modified_count)
        await marcadores.update_one(
            {"_id": marcador},
            {"$set": {"aplicada_en": datetime.now(UTC)}},
            upsert=True,
        )
    except Exception:
        _log.exception("Falló la migración de separación de permisos %s (se reintentará)", marcador)
    return modificados


async def migrar_separacion_permisos() -> int:
    """Dashboards y contratación (marcador ``MARCADOR_SEPARACION_PERMISOS``)."""
    return await _aplicar_separacion_permisos(MARCADOR_SEPARACION_PERMISOS, SEPARACION_PERMISOS)


async def migrar_separacion_permisos_wo_facturadas() -> int:
    """Concede, una sola vez, ``soporte.wo_facturadas.ver``/``.editar`` a roles existentes.

    Quien tenía ``soporte.solicitudes_fabrica.ver`` recibe ``.ver``; quien tenía
    ``soporte.solicitudes_fabrica.actualizar`` recibe ``.editar``. Ver
    ``_aplicar_separacion_permisos``.
    """
    return await _aplicar_separacion_permisos(
        MARCADOR_SEPARACION_WO_FACTURADAS, SEPARACION_PERMISOS_WO_FACTURADAS
    )


async def migrar_separacion_permisos_facturacion() -> int:
    """Separa, una sola vez, ``facturacion.ver`` en los permisos por vista de Facturación.

    Concede los permisos nuevos según ``PASOS_SEPARACION_FACTURACION`` (roles existentes,
    también personalizados; se omiten los ``"*"`` y, donde aplica, ``admin_app``) y al final
    retira ``facturacion.ver`` de todos los roles con ``$pull``. El marcador solo se escribe si
    todo terminó bien, así que es reintentable (cada paso es idempotente; el ``$pull`` va al
    final para que un reintento siga viendo quién tenía el permiso). Nunca interrumpe el
    arranque. Devuelve cuántas modificaciones hizo.
    """
    modificados = 0
    try:
        coleccion = Rol.get_pymongo_collection()
        marcadores = coleccion.database[COLECCION_MIGRACIONES]
        if await marcadores.find_one({"_id": MARCADOR_SEPARACION_FACTURACION}) is not None:
            return 0
        for filtro, nuevo in PASOS_SEPARACION_FACTURACION:
            resultado = await coleccion.update_many(filtro, {"$addToSet": {"permisos": nuevo}})
            modificados += resultado.modified_count
            _log.info("Separación de facturación: +%s en %d rol(es)", nuevo,
                      resultado.modified_count)
        retirado = await coleccion.update_many(
            {"permisos": PERMISO_FACTURACION_OBSOLETO},
            {"$pull": {"permisos": PERMISO_FACTURACION_OBSOLETO}},
        )
        modificados += retirado.modified_count
        await marcadores.update_one(
            {"_id": MARCADOR_SEPARACION_FACTURACION},
            {"$set": {"aplicada_en": datetime.now(UTC)}},
            upsert=True,
        )
    except Exception:
        _log.exception("Falló la separación de permisos de facturación (se reintentará)")
    return modificados


_CAMPOS_LEGACY_SIGUIENTE_ANIO = (
    "horas_siguiente_anio",
    "fecha_entrega_comprometida_siguiente_anio",
    "fecha_real_entrega_siguiente_anio",
)


async def migrar_entregas_siguiente_anio() -> int:
    """Convierte los campos legacy de siguiente año en un elemento de ``entregas_siguiente_anio``.

    Recorre los requerimientos de TODAS las aplicaciones con algún campo legacy no nulo. Con
    horas nulas pero alguna fecha, crea el elemento con horas 0; sin horas ni fechas no hay
    nada que migrar. Cada documento se actualiza con un único ``update_one`` atómico (``$push``
    del elemento + ``$set`` a null de los 3 legacy) condicionado a que los legacy sigan
    intactos, directo a la colección para no tocar ``actualizado_en``. Es idempotente y segura
    ante ejecuciones repetidas o concurrentes. Nunca interrumpe el arranque. Devuelve cuántos
    requerimientos migró.
    """
    migrados = 0
    try:
        coleccion = Requerimiento.get_pymongo_collection()
        filtro_legacy = {"$or": [{c: {"$ne": None}} for c in _CAMPOS_LEGACY_SIGUIENTE_ANIO]}
        proyeccion = {c: 1 for c in _CAMPOS_LEGACY_SIGUIENTE_ANIO} | {"actualizado_en": 1}
        pendientes = await coleccion.find(filtro_legacy, proyeccion).to_list(length=None)
        for doc in pendientes:
            try:
                horas = doc.get("horas_siguiente_anio")
                f_comprometida = doc.get("fecha_entrega_comprometida_siguiente_anio")
                f_real = doc.get("fecha_real_entrega_siguiente_anio")
                if horas is None and f_comprometida is None and f_real is None:
                    continue
                if horas is None:
                    horas = Decimal128("0")
                elif not isinstance(horas, Decimal128):
                    horas = Decimal128(Decimal(str(horas)))
                entrega = {
                    "id": uuid4().hex,
                    "horas": horas,
                    "fecha_entrega_comprometida": f_comprometida,
                    "fecha_real_entrega": f_real,
                    "mes_no_trabajo": None,
                    "creado_en": doc.get("actualizado_en") or datetime.now(UTC),
                }
                # Condición sobre los valores leídos: si otro proceso ya migró, no coincide.
                condicion = {"_id": doc["_id"]} | {
                    c: doc.get(c) for c in _CAMPOS_LEGACY_SIGUIENTE_ANIO
                }
                resultado = await coleccion.update_one(
                    condicion,
                    {
                        "$push": {"entregas_siguiente_anio": entrega},
                        "$set": {c: None for c in _CAMPOS_LEGACY_SIGUIENTE_ANIO},
                    },
                )
                migrados += resultado.modified_count
            except Exception:
                _log.exception("No se pudo migrar entregas de siguiente año de %s", doc.get("_id"))
    except Exception:
        _log.exception("Falló la migración de entregas de siguiente año (se ignora)")
    _log.info("Migración de entregas de siguiente año: %d requerimiento(s) migrado(s)", migrados)
    return migrados


async def sembrar_tema_estacional() -> bool:
    """Crea ``tema_estacional=auto`` (grupo ``apariencia``, global) si no existe la clave.

    Idempotente: si hay una configuración con esa clave, sea cual sea su
    ``aplicacion_id``, no se toca. Devuelve ``True`` si la creó.
    """
    if await Configuracion.find_one(Configuracion.clave == "tema_estacional") is not None:
        return False
    await Configuracion(
        aplicacion_id="global", clave="tema_estacional", valor="auto", grupo="apariencia"
    ).insert()
    _log.info("Parámetro tema_estacional creado con valor 'auto'")
    return True


async def _eliminar_roles_obsoletos(roles: dict[str, Rol]) -> None:
    rol_viewer = roles.get(RolUsuario.VIEWER.value)
    for clave in ROLES_OBSOLETOS:
        rol = await Rol.find_one(Rol.clave == clave)
        if rol is None:
            continue
        if rol_viewer is not None:
            usuarios = await Usuario.find(
                {"$or": [{"rol_id": str(rol.id)}, {"rol": clave}]}
            ).to_list()
            for usuario in usuarios:
                usuario.rol = rol_viewer.clave
                usuario.rol_id = str(rol_viewer.id)
                usuario.permisos = normalizar_permisos(rol_viewer.permisos)
                usuario.marcar_actualizado()
                await usuario.save()
        await rol.delete()
        _log.info("Rol obsoleto eliminado: %s", clave)


async def bootstrap() -> None:
    """Crea la aplicación inicial y el usuario superadmin si no existen.

    Llama ``provisionar_aplicacion`` en cada arranque: la función es
    idempotente y no crea duplicados si los datos ya existen.
    """
    settings = get_settings()

    app_inicial = await Aplicacion.find_one(
        Aplicacion.codigo == settings.aplicacion_inicial_codigo
    )
    if app_inicial is None:
        app_inicial = await Aplicacion(
            codigo=settings.aplicacion_inicial_codigo,
            nombre=settings.aplicacion_inicial_nombre,
            descripcion="Squad inicial con los datos migrados de Liquidador + Workload Manager.",
            creada_por="bootstrap",
        ).insert()
        _log.info("Squad inicial creado: %s", app_inicial.codigo)
    else:
        _log.info("Squad inicial ya existe: %s", app_inicial.codigo)

    # Siempre ejecutar provision: garantiza que categorías y parámetros
    # base estén presentes aunque se haya desplegado en un entorno nuevo
    # o se hayan eliminado datos. La función no crea duplicados.
    await provisionar_aplicacion(app_inicial.codigo)
    await sembrar_tema_estacional()

    roles = await _asegurar_roles_base()
    migrados_base = await migrar_permisos_roles_base()
    migrados_separacion = (
        await migrar_separacion_permisos()
        + await migrar_separacion_permisos_wo_facturadas()
        + await migrar_separacion_permisos_facturacion()
    )
    if migrados_base or migrados_separacion:
        # Refresca los roles en memoria con los permisos migrados.
        roles = await _asegurar_roles_base()
    await _eliminar_roles_obsoletos(roles)
    await migrar_entregas_siguiente_anio()

    superadmin = await Usuario.find_one(Usuario.rol == RolUsuario.SUPERADMIN)
    if superadmin is None:
        rol_superadmin = roles[RolUsuario.SUPERADMIN.value]
        await Usuario(
            nombre=settings.superadmin_nombre,
            email=settings.superadmin_email,
            password_hash=hash_password(settings.superadmin_password),
            rol=RolUsuario.SUPERADMIN.value,
            rol_id=str(rol_superadmin.id),
            aplicaciones_codigos=[settings.aplicacion_inicial_codigo],
            permisos=["*"],
        ).insert()
        _log.info("Usuario superadmin creado: %s", settings.superadmin_email)
    else:
        if not superadmin.rol_id and RolUsuario.SUPERADMIN.value in roles:
            superadmin.rol_id = str(roles[RolUsuario.SUPERADMIN.value].id)
            superadmin.permisos = ["*"]
            superadmin.marcar_actualizado()
            await superadmin.save()
        _log.info("Superadmin ya existe: %s", superadmin.email)

    # Backfill de rol_id para usuarios legacy.
    usuarios = await Usuario.find_all().to_list()
    for usuario in usuarios:
        if usuario.rol_id:
            continue
        clave_rol = (usuario.rol or RolUsuario.VIEWER.value).strip().lower()
        rol_obj = roles.get(clave_rol) or roles.get(RolUsuario.VIEWER.value)
        if rol_obj is None:
            continue
        usuario.rol_id = str(rol_obj.id)
        if not usuario.permisos:
            usuario.permisos = normalizar_permisos(rol_obj.permisos)
        usuario.marcar_actualizado()
        await usuario.save()
