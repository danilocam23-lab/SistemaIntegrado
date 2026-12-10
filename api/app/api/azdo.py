# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Router de integración con Azure DevOps."""
import logging
import re
from collections.abc import Callable
from datetime import datetime
from typing import Any

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel

from app.config import get_settings
from app.documents.aplicacion import Aplicacion
from app.documents.azdo import AzdoEsquemaItem, AzdoEsquemaSyncLog
from app.documents.azdo_config import AzdoConfig
from app.documents.persona import Persona
from app.documents.usuario import Usuario
from app.errors import ErrorDominio, ErrorIntegracion, NoEncontrado
from app.middleware.aplicacion import ContextoAplicacion, contexto_aplicacion, contexto_escritura
from app.security.deps import permiso, usuario_actual
from app.services.azdo_esquema_sync import (
    _tipos_esquema_por_defecto,
    ejecutar_sincronizacion_esquema,
    preparar_corrida,
)
from app.services.azdo_sync import persona_de_usuario, resolver_config
from app.services.azure_devops import AzureDevOpsService, normalizar_org_key

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/azdo", tags=["azure-devops"])


# ── Modelos de entrada ──

class AzdoConfigIn(BaseModel):
    org_url: str = ""
    pat: str | None = None  # None = no cambiar
    default_project: str = ""
    sync_interval: str | None = None  # ya no se usa; None = conservar el guardado
    squad_id: str | None = None
    usuario_id: str | None = None
    target: str = "hitss"


class CampoRequeridoOut(BaseModel):
    ref: str
    name: str
    type: str
    default_value: Any = None


class TiposEsquemaConfigIn(BaseModel):
    activos: list[str]


# ── Resolución jerárquica de config ──

_TARGETS_VALIDOS = {"hitss", "epm"}


def _normalizar_target(target: str | None) -> str:
    valor = (target or "hitss").lower().strip()
    if valor not in _TARGETS_VALIDOS:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "target inválido. Valores permitidos: hitss, epm.",
        )
    return valor


def _scope_base(squad_id: str | None = None, usuario_id: str | None = None) -> str:
    if usuario_id:
        return "user"
    if squad_id:
        return "squad"
    return "app"


def _scope_config(base: str, target: str) -> str:
    return base if target == "hitss" else f"{base}_{target}"


def _describir_scope(scope: str) -> tuple[str, str]:
    if scope.endswith("_epm"):
        return scope.removesuffix("_epm"), "epm"
    return scope, "hitss"


async def _resolver_config(
    aplicacion_id: str,
    target: str = "hitss",
    squad_id: str | None = None,
    usuario_id: str | None = None,
) -> AzdoConfig | None:
    """Resuelve la configuración con prioridad: user > squad > app.

    La lógica vive en ``services.azdo_sync.resolver_config`` (compartida con el resto
    de servicios); aquí solo se valida el target como error HTTP 400.
    """
    return await resolver_config(
        aplicacion_id, _normalizar_target(target), squad_id, usuario_id
    )


async def _resolver_config_contexto(
    ctx: ContextoAplicacion,
    target: str = "hitss",
    squad_id: str | None = None,
    usuario_id: str | None = None,
) -> tuple[AzdoConfig | None, str]:
    """Resuelve la config de Azure DevOps válida para el contexto.

    En modo operativo usa la aplicación activa. En modo consolidado recorre las
    aplicaciones autorizadas y devuelve la primera que tenga org_url y PAT, para
    que un administrador con varias aplicaciones pueda consultar Azure DevOps sin
    tener que seleccionar una concreta.

    Devuelve la config y el código de aplicación con el que se resolvió.
    """
    if not ctx.modo_consolidado:
        return await _resolver_config(ctx.codigo, target, squad_id, usuario_id), ctx.codigo

    for codigo in ctx.codigos:
        cfg = await _resolver_config(codigo, target, squad_id, usuario_id)
        if cfg and cfg.org_url and cfg.pat:
            return cfg, codigo
    return None, ctx.codigos[0] if ctx.codigos else ""


async def _resolver_org_key_compartido(target: str) -> str | None:
    """Último recurso para lecturas del espejo ``AzdoEsquemaItem`` (ya
    sincronizado, no multi-tenant): si no hay config resuelta por
    usuario/squad/app para quien pregunta, toma el ``org_url`` de CUALQUIER
    ``AzdoConfig`` del target que lo tenga definido, sin exigir PAT ni que
    pertenezca a la aplicación activa. El PAT solo hace falta para
    *sincronizar*; leer el espejo ya sincronizado solo necesita saber su
    ``org_key``, que es un dato compartido por toda la organización, no un
    secreto por tenant.
    """
    sufijo = "" if target == "hitss" else "_epm"
    cfg = await AzdoConfig.find_one(
        {
            "scope": {"$in": [f"app{sufijo}", f"squad{sufijo}", f"user{sufijo}"]},
            "org_url": {"$ne": ""},
        }
    )
    return normalizar_org_key(cfg.org_url) if cfg else None


async def _crear_servicio_desde_config(cfg: AzdoConfig) -> AzureDevOpsService:
    if not cfg.org_url or not cfg.pat:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Falta configurar URL de organización y/o PAT en la vista de Azure DevOps.",
        )
    return AzureDevOpsService(cfg.org_url, cfg.pat)


def _separar_csv(valor: str | None) -> list[str]:
    if not valor:
        return []
    return [parte.strip() for parte in valor.split(",") if parte.strip()]


_persona_de_usuario = persona_de_usuario


def _es_superadmin_configurado(usuario: Usuario) -> bool:
    """Indica si el usuario es el superadministrador configurado en settings."""
    settings = get_settings()
    return usuario.email.strip().lower() == settings.superadmin_email.strip().lower()


async def _usuario_id_efectivo(usuario: Usuario, usuario_id: str | None) -> str | None:
    """Devuelve el usuario_id solicitado si está permitido, o la persona del usuario.

    Solo el superadministrador configurado puede consultar con la configuración de
    otra persona; el resto queda restringido a la suya.
    """
    propia = await _persona_de_usuario(usuario)
    if not usuario_id:
        return propia
    if usuario_id == propia:
        return usuario_id
    if _es_superadmin_configurado(usuario):
        return usuario_id
    raise HTTPException(
        status.HTTP_403_FORBIDDEN,
        "Solo puedes consultar Azure DevOps con tu propia configuración.",
    )


async def _validar_propiedad_usuario(usuario: Usuario, usuario_id: str | None) -> None:
    """Impide configurar el Azure DevOps de otra persona salvo al superadmin."""
    if not usuario_id:
        return
    if _es_superadmin_configurado(usuario):
        return
    if usuario_id != await _persona_de_usuario(usuario):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Solo puedes configurar tu propio Azure DevOps.",
        )


async def _resolver_proyecto_esquema(
    proyecto: str | None,
    cfg: AzdoConfig | None,
) -> str:
    """Resuelve el proyecto explícito o, si hay ``cfg``, su ``default_project``.

    ``cfg`` puede ser ``None`` cuando el árbol sincronizado se lee sin
    configuración propia (ver ``_resolver_org_key_compartido``): en ese caso
    el proyecto debe venir explícito en la petición, no hay dónde más buscarlo.
    """
    proyecto_resuelto = (proyecto or "").strip() or (
        (cfg.default_project or "").strip() if cfg else ""
    )
    if not proyecto_resuelto:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Falta configurar el proyecto por defecto de Azure DevOps.",
        )
    return proyecto_resuelto


def _mensaje_azure(exc: Exception, longitud_maxima: int = 300) -> str | None:
    """Extrae solo el mensaje seguro de Azure desde el RuntimeError del cliente."""
    if not isinstance(exc, RuntimeError):
        return None
    match = re.match(r"^Azure DevOps API \d+: (?P<mensaje>.*)", str(exc), re.DOTALL)
    if not match:
        return None
    mensaje = " ".join(match.group("mensaje").split())
    if len(mensaje) > longitud_maxima:
        return f"{mensaje[:longitud_maxima].rstrip()}..."
    return mensaje


def _mapear_error_esquema(exc: Exception, proyecto: str) -> ErrorDominio:
    """Traduce un fallo de la API de esquema a un error de dominio.

    Un 404 de Azure DevOps sobre una ruta de ámbito de proyecto casi siempre
    significa que el proyecto configurado no existe o no es accesible; ese caso
    merece un mensaje accionable. Para errores de API de Azure se muestra solo
    el mensaje acotado que devuelve Azure, sin trazas ni datos internos; los
    fallos de red conservan el mensaje neutro de ``ErrorIntegracion``.
    """
    mensaje_azure = _mensaje_azure(exc)
    if isinstance(exc, RuntimeError) and str(exc).startswith("Azure DevOps API 404:"):
        return NoEncontrado(
            f"El proyecto '{proyecto}' no existe o no es accesible en Azure DevOps. "
            "Revisa el proyecto por defecto configurado."
        )
    if not mensaje_azure:
        return ErrorIntegracion("No se pudo obtener el esquema de Azure DevOps.")
    if "VS402337" in mensaje_azure:
        return ErrorIntegracion(
            "La consulta supera el límite de 20.000 work items de Azure DevOps. "
            "Acótala configurando iteraciones para el squad. "
            f"Detalle de Azure: {mensaje_azure}"
        )
    if "TF51011" in mensaje_azure:
        return ErrorIntegracion(
            "La ruta de iteración configurada no existe en Azure DevOps. Escríbela "
            "completa, empezando por el nombre del proyecto. "
            f"Detalle de Azure: {mensaje_azure}"
        )
    return ErrorIntegracion(
        f"No se pudo obtener el esquema de Azure DevOps. Detalle de Azure: {mensaje_azure}"
    )


async def _tipos_esquema_activos(
    cfg: AzdoConfig,
    svc: AzureDevOpsService,
    proyecto: str,
) -> list[str]:
    """Devuelve tipos configurados o el valor por defecto histórico."""
    if cfg.tipos_esquema_activos:
        return cfg.tipos_esquema_activos
    return await _tipos_esquema_por_defecto(svc, proyecto)


def _construir_arbol(items: list[dict]) -> list[dict]:
    indice = {
        item["azdo_id"]: {**item, "hijos": [], "hijos_pendientes": item.get("hijos_pendientes", 0)}
        for item in items
    }
    raices: list[dict] = []
    colocados: set[int] = set()

    def crea_ciclo(nodo_id: int, padre_id: int) -> bool:
        visitados = {nodo_id}
        actual_id: int | None = padre_id
        while actual_id is not None and actual_id in indice:
            if actual_id in visitados:
                return True
            visitados.add(actual_id)
            siguiente_id = indice[actual_id].get("parent_id")
            actual_id = siguiente_id if isinstance(siguiente_id, int) else None
        return False

    for nodo_id in sorted(indice):
        if nodo_id in colocados:
            continue
        nodo = indice[nodo_id]
        parent_id = nodo.get("parent_id")
        if (
            isinstance(parent_id, int)
            and parent_id in indice
            and not crea_ciclo(nodo_id, parent_id)
        ):
            indice[parent_id]["hijos"].append(nodo)
        else:
            raices.append(nodo)
        colocados.add(nodo_id)

    def ordenar(nodos: list[dict]) -> None:
        nodos.sort(key=lambda n: n["azdo_id"])
        for nodo in nodos:
            ordenar(nodo["hijos"])

    ordenar(raices)
    return raices


def _normalizar_iteracion_para_comparar(iteracion: str) -> str:
    return iteracion.strip(" \t\r\n\\").casefold()


def _ruta_empieza_por_proyecto(ruta: str, proyecto: str) -> bool:
    ruta_normalizada = _normalizar_iteracion_para_comparar(ruta)
    proyecto_normalizado = _normalizar_iteracion_para_comparar(proyecto)
    return bool(
        ruta_normalizada
        and proyecto_normalizado
        and (
            ruta_normalizada == proyecto_normalizado
            or ruta_normalizada.startswith(f"{proyecto_normalizado}\\")
        )
    )


def _normalizar_iteracion_con_proyecto(iteracion: str, proyecto: str) -> str:
    """Completa rutas cortas porque Azure exige iteraciones con nombre de proyecto.

    Los administradores pueden escribir ``CRM`` por comodidad, pero WIQL necesita
    ``Proyecto\\CRM``. Una ruta que ya empieza por el proyecto se conserva intacta.
    """
    ruta = iteracion.strip(" \t\r\n\\")
    proyecto_limpio = proyecto.strip(" \t\r\n\\")
    if not ruta or not proyecto_limpio or _ruta_empieza_por_proyecto(ruta, proyecto_limpio):
        return ruta
    return f"{proyecto_limpio}\\{ruta}"


def _normalizar_iteraciones_con_proyecto(iteraciones: list[str], proyecto: str) -> list[str]:
    normalizadas: list[str] = []
    vistas: set[str] = set()
    for iteracion in iteraciones:
        normalizada = _normalizar_iteracion_con_proyecto(iteracion, proyecto)
        if normalizada and normalizada not in vistas:
            normalizadas.append(normalizada)
            vistas.add(normalizada)
    return normalizadas


def _iteracion_habilitada(iteracion: str, permitida: str) -> bool:
    """Indica si una iteración coincide con una permitida o cuelga de ella."""
    pedida = _normalizar_iteracion_para_comparar(iteracion)
    base = _normalizar_iteracion_para_comparar(permitida)
    return bool(pedida and base and (pedida == base or pedida.startswith(f"{base}\\")))


async def _iteraciones_permitidas_contexto(ctx: ContextoAplicacion) -> list[str]:
    """Une las iteraciones habilitadas de las aplicaciones del contexto."""
    aplicaciones = await Aplicacion.find({"codigo": {"$in": ctx.codigos}}).to_list()
    por_codigo = {app.codigo: app for app in aplicaciones}
    permitidas: list[str] = []
    vistas: set[str] = set()
    for codigo in ctx.codigos:
        app = por_codigo.get(codigo)
        if app is None:
            continue
        for iteracion in app.iteraciones_lista():
            if iteracion not in vistas:
                permitidas.append(iteracion)
                vistas.add(iteracion)
    return permitidas


def _resolver_iteraciones_consulta(
    iteraciones_permitidas: list[str],
    iteration_path: str | None,
    proyecto: str,
) -> tuple[list[str] | None, bool]:
    """Resuelve las rutas de iteración que se enviarán a WIQL."""
    permitidas = _normalizar_iteraciones_con_proyecto(iteraciones_permitidas, proyecto)
    pedida = (
        _normalizar_iteracion_con_proyecto(iteration_path, proyecto) if iteration_path else ""
    )
    if not permitidas:
        return ([pedida] if pedida else None), False

    if pedida:
        habilitada = any(_iteracion_habilitada(pedida, permitida) for permitida in permitidas)
        if not habilitada:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "La iteración solicitada no está habilitada para el squad.",
            )
        return [pedida], True

    return permitidas, True


# ── Endpoints de configuración ──

@router.get("/config", dependencies=[permiso("azure_devops.ver")])
async def obtener_config(
    target: str = "hitss",
    squad_id: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
):
    """Devuelve la config AzDO por target (hitss|epm) y jerarquía user > squad > app."""
    target = _normalizar_target(target)
    await _validar_propiedad_usuario(usuario, usuario_id)
    cfg, _ = await _resolver_config_contexto(ctx, target, squad_id, usuario_id)
    if not cfg:
        return {
            "scope": "app",
            "target": target,
            "org_url": "",
            "pat_guardado": False,
            "pat": "",
            "default_project": "",
            "sync_interval": "manual",
            "squad_id": None,
            "usuario_id": None,
            "learned_fields": None,
        }
    return {
        "scope": _describir_scope(cfg.scope)[0],
        "target": target,
        "org_url": cfg.org_url,
        "pat_guardado": bool(cfg.pat),
        "pat": cfg.pat or "",
        "default_project": cfg.default_project,
        "sync_interval": cfg.sync_interval,
        "squad_id": cfg.squad_id,
        "usuario_id": cfg.usuario_id,
        "learned_fields": cfg.learned_fields,
    }


@router.get("/config/all", dependencies=[permiso("azure_devops.ver")])
async def listar_configs(ctx: ContextoAplicacion = Depends(contexto_aplicacion)):
    """Lista todas las configuraciones AzDO de la aplicación (app, squads, users)."""
    configs = await AzdoConfig.find(ctx.filtro()).sort("scope").to_list()
    return [
        {
            "id": str(c.id),
            "aplicacion_id": c.aplicacion_id,
            "scope": _describir_scope(c.scope)[0],
            "target": _describir_scope(c.scope)[1],
            "org_url": c.org_url,
            "pat_guardado": bool(c.pat),
            "default_project": c.default_project,
            "sync_interval": c.sync_interval,
            "squad_id": c.squad_id,
            "usuario_id": c.usuario_id,
        }
        for c in configs
    ]


@router.put("/config")
async def guardar_config(
    datos: AzdoConfigIn,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    _: object = permiso("azure_devops.editar"),
):
    """Guarda la config AzDO para HITSS o EPM según ``target``."""
    target = _normalizar_target(datos.target)
    await _validar_propiedad_usuario(usuario, datos.usuario_id)
    scope = _scope_config(_scope_base(datos.squad_id, datos.usuario_id), target)

    cfg = await AzdoConfig.find_one(
        AzdoConfig.aplicacion_id == ctx.codigo,
        AzdoConfig.scope == scope,
        AzdoConfig.squad_id == datos.squad_id,
        AzdoConfig.usuario_id == datos.usuario_id,
    )

    if cfg is None:
        cfg = AzdoConfig(
            aplicacion_id=ctx.codigo,
            scope=scope,
            squad_id=datos.squad_id,
            usuario_id=datos.usuario_id,
            org_url=datos.org_url,
            pat=datos.pat or "",
            default_project=datos.default_project,
            sync_interval=datos.sync_interval or "manual",
        )
        await cfg.insert()
    else:
        cfg.org_url = datos.org_url
        cfg.default_project = datos.default_project
        if datos.sync_interval is not None:
            cfg.sync_interval = datos.sync_interval
        if datos.pat is not None:
            cfg.pat = datos.pat
        cfg.marcar_actualizado()
        await cfg.save()

    return {
        "ok": True,
        "scope": _describir_scope(cfg.scope)[0],
        "target": target,
        "org_url": cfg.org_url,
        "pat_guardado": bool(cfg.pat),
        "default_project": cfg.default_project,
    }


@router.delete("/config")
async def eliminar_config(
    target: str = "hitss",
    squad_id: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    _: object = permiso("azure_devops.editar"),
):
    """Elimina una config de squad o usuario (no permite eliminar la de app)."""
    if not squad_id and not usuario_id:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Solo se pueden eliminar configs de squad o usuario, no la global.",
        )
    await _validar_propiedad_usuario(usuario, usuario_id)
    target = _normalizar_target(target)
    scope = _scope_config("user" if usuario_id else "squad", target)
    cfg = await AzdoConfig.find_one(
        AzdoConfig.aplicacion_id == ctx.codigo,
        AzdoConfig.scope == scope,
        AzdoConfig.squad_id == squad_id,
        AzdoConfig.usuario_id == usuario_id,
    )
    if cfg:
        await cfg.delete()
    return {"ok": True}


@router.get("/personas-config", dependencies=[permiso("azure_devops.ver")])
async def personas_config(
    target: str = "hitss",
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    """Lista las personas que el usuario puede configurar y su estado de config.

    Solo el superadmin puede elegir cualquier persona; el resto solo se ve a sí
    mismo. Para cada persona se indica si ya tiene config de Azure DevOps para el
    ``target`` dado, sin exponer nunca el PAT.
    """
    target = _normalizar_target(target)
    puede_elegir_cualquiera = _es_superadmin_configurado(usuario)
    persona_propia_id = await _persona_de_usuario(usuario)

    if puede_elegir_cualquiera:
        personas = (
            await Persona.find(ctx.filtro(), Persona.activo == True)  # noqa: E712
            .sort("nombre")
            .to_list()
        )
    elif persona_propia_id:
        persona = await Persona.get(persona_propia_id)
        personas = [persona] if persona else []
    else:
        personas = []

    scope_user = _scope_config("user", target)
    configs = await AzdoConfig.find(ctx.filtro(), AzdoConfig.scope == scope_user).to_list()
    mapa_config = {c.usuario_id: c for c in configs if c.usuario_id}

    salida = []
    for persona in personas:
        cfg = mapa_config.get(str(persona.id))
        salida.append(
            {
                "id": str(persona.id),
                "nombre": persona.nombre,
                "email": persona.email or "",
                "tiene_config": cfg is not None,
                "org_url": cfg.org_url if cfg else "",
                "default_project": cfg.default_project if cfg else "",
            }
        )

    return {
        "puede_elegir_cualquiera": puede_elegir_cualquiera,
        "persona_propia_id": persona_propia_id,
        "personas": salida,
    }


# ── Test de conexión ──

@router.get("/test", dependencies=[permiso("azure_devops.ver")])
async def test_conexion(
    target: str = "hitss",
    squad_id: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    """Verifica la conexión con Azure DevOps usando la config resuelta."""
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _ = await _resolver_config_contexto(ctx, target, squad_id, usuario_id_efectivo)
    if not cfg or not cfg.org_url or not cfg.pat:
        return {"ok": False, "error": "Falta configurar URL y/o PAT de Azure DevOps."}
    svc = AzureDevOpsService(cfg.org_url, cfg.pat)
    return await svc.test_conexion()


# ── Campos requeridos (descubrimiento) ──

@router.get("/campos-requeridos")
async def campos_requeridos(
    target: str = "hitss",
    squad_id: str | None = None,
    usuario_id: str | None = None,
    ctx: ContextoAplicacion = Depends(contexto_escritura),
    _: object = permiso("azure_devops.editar"),
) -> dict[str, list[dict]]:
    """Descubre los campos requeridos para Feature, User Story/PBI y Task.

    Intenta crear un work item de prueba con título mínimo, parsea los errores
    400 para identificar campos obligatorios, y luego devuelve la lista.
    Los resultados se cachean en la config (learned_fields).
    """
    cfg = await _resolver_config(ctx.codigo, target, squad_id, usuario_id)
    if not cfg or not cfg.org_url or not cfg.pat:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Falta configurar URL y/o PAT de Azure DevOps.",
        )
    if not cfg.default_project:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Falta configurar el proyecto por defecto.",
        )

    svc = AzureDevOpsService(cfg.org_url, cfg.pat)
    proyecto = cfg.default_project
    wit_types = await svc.obtener_tipos_work_item(proyecto)

    resultado: dict[str, list[dict]] = {}
    all_learned: dict[str, dict] = {}

    for logical_name, real_name in wit_types.items():
        if logical_name not in ("feature", "userStory", "task"):
            continue

        # Intentar crear con campos mínimos para descubrir los requeridos
        campos_base = {"System.Title": f"__DISCOVERY__{logical_name}"}
        try:
            wi = await svc.crear_work_item(proyecto, real_name, campos_base.copy())
            # Si se creó sin error, eliminar el WI de prueba
            import httpx
            async with httpx.AsyncClient(timeout=30) as http:
                try:
                    delete_url = svc._url(f"/_apis/wit/workitems/{wi['id']}")
                    await http.delete(delete_url, headers=svc.headers, params={"destroy": "true"})
                except Exception:
                    pass
        except RuntimeError:
            pass

        # Recoger los campos aprendidos del retry
        cache_key = f"{proyecto}|{real_name}"
        learned = svc._learned_fields.get(cache_key, {})
        all_learned[cache_key] = learned

        # Obtener field map para nombres legibles
        field_map = await svc._obtener_field_map(proyecto)
        inv_map = {v["referenceName"]: k for k, v in field_map.items()}

        campos_lista: list[dict[str, Any]] = []
        # Campos estándar siempre requeridos
        standard: dict[str, dict[str, Any]] = {
            "System.Title": {
                "name": "Title",
                "type": "string",
                "default": "(nombre de la tarea)",
            },
        }
        if logical_name == "task":
            standard.update({
                "Microsoft.VSTS.Common.Activity": {
                    "name": "Activity",
                    "type": "string",
                    "default": "Development",
                },
                "Microsoft.VSTS.Scheduling.OriginalEstimate": {
                    "name": "Original Estimate",
                    "type": "double",
                    "default": 0,
                },
                "Microsoft.VSTS.Scheduling.RemainingWork": {
                    "name": "Remaining Work",
                    "type": "double",
                    "default": 0,
                },
                "Microsoft.VSTS.Scheduling.CompletedWork": {
                    "name": "Completed Work",
                    "type": "double",
                    "default": 0,
                },
                "Microsoft.VSTS.Scheduling.StartDate": {
                    "name": "Start Date",
                    "type": "dateTime",
                    "default": "(fecha actual)",
                },
                "Microsoft.VSTS.Scheduling.FinishDate": {
                    "name": "Finish Date",
                    "type": "dateTime",
                    "default": "(fecha actual)",
                },
            })
        elif logical_name == "userStory":
            standard.update({
                "System.Description": {
                    "name": "Description",
                    "type": "html",
                    "default": "<div>(título)</div>",
                },
                "Microsoft.VSTS.Common.AcceptanceCriteria": {
                    "name": "Acceptance Criteria",
                    "type": "html",
                    "default": "<div>(título)</div>",
                },
                "Microsoft.VSTS.Scheduling.StartDate": {
                    "name": "Start Date",
                    "type": "dateTime",
                    "default": "(fecha actual)",
                },
                "Microsoft.VSTS.Scheduling.FinishDate": {
                    "name": "Finish Date",
                    "type": "dateTime",
                    "default": "(fecha actual)",
                },
            })
        elif logical_name == "feature":
            standard.update({
                "Microsoft.VSTS.Scheduling.StartDate": {
                    "name": "Start Date",
                    "type": "dateTime",
                    "default": "(fecha actual)",
                },
                "Microsoft.VSTS.Scheduling.TargetDate": {
                    "name": "Target Date",
                    "type": "dateTime",
                    "default": "(fecha actual)",
                },
            })

        for ref, info in standard.items():
            campos_lista.append({
                "ref": ref,
                "name": info["name"],
                "type": info["type"],
                "default_value": info["default"],
                "source": "standard",
            })

        # Campos custom descubiertos por retry
        for ref, val in learned.items():
            if ref in standard:
                continue
            name = inv_map.get(ref, ref.split(".")[-1])
            field_info = field_map.get(name, {})
            campo_type = field_info.get("type", "string") if field_info else "string"
            display_val = val
            if val == "__TODAY__":
                display_val = "(fecha actual)"
            elif val == "__HTML_TITLE__":
                display_val = "<div>(título)</div>"
            elif val == "__TITLE__":
                display_val = "(título)"
            campos_lista.append({
                "ref": ref,
                "name": name.title() if name == name.lower() else name,
                "type": campo_type,
                "default_value": display_val,
                "source": "discovered",
            })

        resultado[logical_name] = campos_lista

    # Guardar learned fields en la config
    if all_learned:
        cfg.learned_fields = all_learned
        cfg.marcar_actualizado()
        await cfg.save()

    return resultado


# ── Proyectos e iteraciones ──

@router.get("/proyectos", dependencies=[permiso("azure_devops.ver")])
async def proyectos(
    target: str = "hitss",
    squad_id: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> list[dict]:
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _ = await _resolver_config_contexto(ctx, target, squad_id, usuario_id_efectivo)
    if not cfg:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    svc = await _crear_servicio_desde_config(cfg)
    try:
        return await svc.obtener_proyectos()
    except RuntimeError as exc:
        # El mensaje de RuntimeError incluye el cuerpo crudo de la respuesta de
        # Azure DevOps (ADR-0008 E4): ErrorIntegracion queda >=500, así que el
        # handler global de app/errors.py lo registra completo (con la cadena
        # `from exc`) y al cliente solo le llega un mensaje neutro + error_id.
        raise ErrorIntegracion("No se pudo obtener los proyectos de Azure DevOps.") from exc


@router.get("/iteraciones", dependencies=[permiso("azure_devops.ver")])
async def iteraciones(
    proyecto: str,
    target: str = "hitss",
    squad_id: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> list[dict]:
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _ = await _resolver_config_contexto(ctx, target, squad_id, usuario_id_efectivo)
    if not cfg:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    svc = await _crear_servicio_desde_config(cfg)
    try:
        return await svc.obtener_iteraciones(proyecto)
    except RuntimeError as exc:
        raise ErrorIntegracion("No se pudo obtener las iteraciones de Azure DevOps.") from exc


# ── Esquema de Azure DevOps (solo lectura en vivo) ──

@router.get("/esquema/tipos", dependencies=[permiso("azure_devops.ver")])
async def esquema_tipos(
    target: str = "hitss",
    proyecto: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    target = _normalizar_target(target)
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _ = await _resolver_config_contexto(ctx, target, None, usuario_id_efectivo)
    if not cfg:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    proyecto_resuelto = await _resolver_proyecto_esquema(proyecto, cfg)
    svc = await _crear_servicio_desde_config(cfg)
    try:
        return {
            "proyecto": proyecto_resuelto,
            "tipos": await svc.obtener_tipos_proceso(proyecto_resuelto),
            "jerarquia": await svc.obtener_jerarquia_backlog(proyecto_resuelto),
            "activos": await _tipos_esquema_activos(cfg, svc, proyecto_resuelto),
        }
    except (RuntimeError, httpx.HTTPError) as exc:
        raise _mapear_error_esquema(exc, proyecto_resuelto) from exc


@router.get("/esquema/iteraciones-permitidas", dependencies=[permiso("azure_devops.ver")])
async def esquema_iteraciones_permitidas(
    target: str = "hitss",
    proyecto: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    target = _normalizar_target(target)
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _ = await _resolver_config_contexto(ctx, target, None, usuario_id_efectivo)
    if not cfg:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    proyecto_resuelto = await _resolver_proyecto_esquema(proyecto, cfg)
    iteraciones = _normalizar_iteraciones_con_proyecto(
        await _iteraciones_permitidas_contexto(ctx),
        proyecto_resuelto,
    )
    return {"proyecto": proyecto_resuelto, "iteraciones": iteraciones}


@router.get("/esquema/tipos-config", dependencies=[permiso("azure_devops.ver")])
async def esquema_tipos_config(
    target: str = "hitss",
    proyecto: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    target = _normalizar_target(target)
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _ = await _resolver_config_contexto(ctx, target, None, usuario_id_efectivo)
    if not cfg:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    proyecto_resuelto = await _resolver_proyecto_esquema(proyecto, cfg)
    svc = await _crear_servicio_desde_config(cfg)
    try:
        disponibles = await svc.obtener_tipos_proceso(proyecto_resuelto)
        activos = await _tipos_esquema_activos(cfg, svc, proyecto_resuelto)
        return {"disponibles": disponibles, "activos": activos}
    except (RuntimeError, httpx.HTTPError) as exc:
        raise _mapear_error_esquema(exc, proyecto_resuelto) from exc


@router.put("/esquema/tipos-config")
async def guardar_esquema_tipos_config(
    datos: TiposEsquemaConfigIn,
    target: str = "hitss",
    proyecto: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
    _: object = permiso("azure_devops.editar"),
) -> dict:
    """Guarda los tipos activos en la misma config que leerán los endpoints de esquema.

    En modo consolidado ``_resolver_config_contexto`` devuelve la primera config
    con org_url y PAT; guardar ahí es intencional porque ``GET /tipos-config`` y
    ``GET /arbol`` resuelven con la misma función, así que leen lo mismo que se
    acaba de escribir.
    """
    target = _normalizar_target(target)
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _aplicacion_config_id = await _resolver_config_contexto(
        ctx,
        target,
        None,
        usuario_id_efectivo,
    )
    if not cfg:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    proyecto_resuelto = await _resolver_proyecto_esquema(proyecto, cfg)
    activos: list[str] = []
    vistos: set[str] = set()
    for tipo in datos.activos:
        nombre = tipo.strip()
        if nombre and nombre not in vistos:
            activos.append(nombre)
            vistos.add(nombre)
    cfg.tipos_esquema_activos = activos
    cfg.marcar_actualizado()
    await cfg.save()
    return {"proyecto": proyecto_resuelto, "activos": cfg.tipos_esquema_activos}


_ORIGENES_ESQUEMA = {"sincronizado", "vivo"}


def _normalizar_origen(origen: str | None) -> str:
    valor = (origen or "sincronizado").lower().strip()
    if valor not in _ORIGENES_ESQUEMA:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "origen inválido. Valores permitidos: sincronizado, vivo.",
        )
    return valor


def _regex_iteracion_esquema(iteracion: str) -> dict:
    """Filtro Mongo que replica la semántica de ``_iteracion_habilitada``.

    Una ruta coincide si es igual a la permitida o cuelga de ella con separador
    ``\\``. Se escapa la expresión (``re.escape``) para que ``Proyecto\\CRM`` no
    arrastre ``Proyecto\\CRM2``, y se exige backslash o fin de cadena.
    """
    patron = f"^{re.escape(iteracion)}(\\\\|$)"
    return {"iteration_path": {"$regex": patron, "$options": "i"}}


def _esquema_item_a_nodo(doc: AzdoEsquemaItem, contexto: bool = False) -> dict:
    """Convierte un documento del espejo a la forma que produce
    ``_normalizar_esquema``, para que ``_construir_arbol`` y el frontend no noten
    diferencia con el modo vivo."""
    return {
        "azdo_id": doc.azdo_id,
        "tipo": doc.tipo,
        "titulo": doc.titulo,
        "estado": doc.estado,
        "asignado_a": doc.asignado_a,
        "original_estimate": doc.original_estimate,
        "completed_work": doc.completed_work,
        "remaining_work": doc.remaining_work,
        "fecha_inicio": doc.fecha_inicio.isoformat() if doc.fecha_inicio else None,
        "iteration_path": doc.iteration_path,
        "area_path": doc.area_path,
        "tags": doc.tags,
        "url": doc.url,
        "url_api": doc.url,
        "parent_id": doc.parent_id,
        "contexto": contexto,
        "hijos_pendientes": 0,
    }


async def _recuperar_ancestros_sincronizados(
    org_key: str, proyecto: str, items: list[dict], profundidad_maxima: int = 5
) -> None:
    """Sube por ``parent_id`` trayendo del espejo los padres que falten.

    Igual que ``_completar_ancestros_esquema`` en el modo vivo: sin esto el árbol
    se aplana, porque ``_construir_arbol`` convierte en raíz todo nodo cuyo padre
    no esté en el conjunto, y las épicas/features viven fuera del sprint. Los
    ancestros se marcan con ``contexto=True`` y no cuentan contra ``limite``.
    """
    presentes = {item["azdo_id"] for item in items}
    sin_resultado: set[int] = set()
    for _ in range(profundidad_maxima):
        faltantes = [
            item["parent_id"]
            for item in items
            if isinstance(item.get("parent_id"), int)
            and item["parent_id"] not in presentes
            and item["parent_id"] not in sin_resultado
        ]
        faltantes = list(dict.fromkeys(faltantes))
        if not faltantes:
            break
        docs = await AzdoEsquemaItem.find(
            {"org_key": org_key, "proyecto": proyecto, "azdo_id": {"$in": faltantes}}
        ).to_list()
        if not docs:
            sin_resultado.update(faltantes)
            continue
        for doc in docs:
            if doc.azdo_id not in presentes:
                items.append(_esquema_item_a_nodo(doc, contexto=True))
                presentes.add(doc.azdo_id)
        encontrados = {doc.azdo_id for doc in docs}
        sin_resultado.update(set(faltantes) - encontrados)


# Tope de hijos directos por llamada a ``/esquema/hijos`` y tamaño de lote de los ``$in``
# sobre ``parent_id`` (constantes de módulo para poder acotarlas en tests).
_MAX_HIJOS_ESQUEMA = 500
_LOTE_PARENT_IDS = 1000


def _filtro_esquema_sincronizado(
    org_key: str,
    proyecto: str,
    tipos: list[str],
    estados: list[str],
    iteraciones_consulta: list[str] | None,
) -> dict:
    """Filtro Mongo común del espejo (tipos, estados e iteraciones permitidas)."""
    filtro: dict = {"org_key": org_key, "proyecto": proyecto}
    if tipos:
        filtro["tipo"] = {"$in": tipos}
    if estados:
        filtro["estado"] = {"$in": estados}
    if iteraciones_consulta:
        filtro["$or"] = [_regex_iteracion_esquema(it) for it in iteraciones_consulta]
    return filtro


def _lotes(valores: list[int]) -> list[list[int]]:
    return [valores[i : i + _LOTE_PARENT_IDS] for i in range(0, len(valores), _LOTE_PARENT_IDS)]


async def _ids_raices_filtradas(filtro: dict, tope: int) -> list[int]:
    """Ids (orden ``azdo_id``, máx. ``tope``) de los coincidentes sin padre coincidente.

    Raíz = ``parent_id`` nulo o padre que no cumple el filtro / no existe en el espejo.
    Se resuelve en MongoDB con ``$lookup`` (índice único sobre ``azdo_id``) y se corta
    con ``$limit`` sin cargar el conjunto completo.
    """
    extra = {k: v for k, v in filtro.items() if k not in ("org_key", "proyecto")}
    pipeline: list[dict] = [
        {"$match": filtro},
        {"$sort": {"azdo_id": 1}},
        {
            "$lookup": {
                "from": AzdoEsquemaItem.get_collection_name(),
                "let": {"padre": "$parent_id"},
                "pipeline": [
                    {
                        "$match": {
                            "org_key": filtro["org_key"],
                            "proyecto": filtro["proyecto"],
                            "$expr": {"$eq": ["$azdo_id", "$$padre"]},
                        }
                    },
                    {"$match": extra},
                    {"$limit": 1},
                    {"$project": {"_id": 1}},
                ],
                "as": "_padre",
            }
        },
        {"$match": {"_padre": {"$size": 0}}},
        {"$limit": tope},
        {"$project": {"_id": 0, "azdo_id": 1}},
    ]
    filas = await AzdoEsquemaItem.aggregate(pipeline).to_list()
    return [fila["azdo_id"] for fila in filas]


async def _hijos_de_padres(filtro: dict, padres: list[int], tope: int) -> list[AzdoEsquemaItem]:
    """Hijos directos (que cumplen ``filtro``) de ``padres``, orden ``azdo_id``, máx. ``tope``."""
    hallados: list[AzdoEsquemaItem] = []
    for lote in _lotes(padres):
        hallados.extend(
            await AzdoEsquemaItem.find({**filtro, "parent_id": {"$in": lote}})
            .sort("+azdo_id")
            .limit(tope)
            .to_list()
        )
    hallados.sort(key=lambda d: d.azdo_id)
    return hallados[:tope]


async def _seleccionar_por_niveles(filtro: dict, limite: int) -> list[AzdoEsquemaItem]:
    """Elige hasta ``limite`` documentos de arriba hacia abajo, nivel a nivel."""
    ids_raices = await _ids_raices_filtradas(filtro, limite)
    seleccion: list[AzdoEsquemaItem] = []
    if ids_raices:
        seleccion = (
            await AzdoEsquemaItem.find(
                {**filtro, "azdo_id": {"$in": ids_raices}}
            )
            .sort("+azdo_id")
            .to_list()
        )
    vistos = {d.azdo_id for d in seleccion}
    nivel = [d.azdo_id for d in seleccion]
    while nivel and len(seleccion) < limite:
        hijos = await _hijos_de_padres(filtro, nivel, limite - len(seleccion))
        hijos = [h for h in hijos if h.azdo_id not in vistos]
        seleccion.extend(hijos)
        vistos.update(h.azdo_id for h in hijos)
        nivel = [h.azdo_id for h in hijos]
    return seleccion


async def _asignar_hijos_pendientes(filtro: dict, items: list[dict]) -> None:
    """Rellena ``hijos_pendientes``: hijos directos que cumplen ``filtro`` y no están."""
    if not items:
        return
    incluidos: dict[int, int] = {}
    for item in items:
        padre = item.get("parent_id")
        if isinstance(padre, int):
            incluidos[padre] = incluidos.get(padre, 0) + 1
    totales: dict[int, int] = {}
    for lote in _lotes([item["azdo_id"] for item in items]):
        filas = await AzdoEsquemaItem.aggregate(
            [
                {"$match": {**filtro, "parent_id": {"$in": lote}}},
                {"$group": {"_id": "$parent_id", "n": {"$sum": 1}}},
            ]
        ).to_list()
        totales.update({fila["_id"]: fila["n"] for fila in filas})
    for item in items:
        pendientes = totales.get(item["azdo_id"], 0) - incluidos.get(item["azdo_id"], 0)
        item["hijos_pendientes"] = max(pendientes, 0)


async def _esquema_arbol_sincronizado(
    org_key: str,
    proyecto: str,
    tipos: list[str],
    estados: list[str],
    iteraciones_consulta: list[str] | None,
    filtrado_por_squad: bool,
    limite: int,
) -> dict:
    """Lee el árbol de esquema desde el espejo ``azdo_esquema_items``.

    Si los coincidentes superan ``limite`` se elige de arriba hacia abajo por
    niveles (raíces, hijos, nietos...) para que el árbol quede sin huérfanos; los
    hijos no incluidos se anuncian en ``hijos_pendientes``.
    """
    filtro = _filtro_esquema_sincronizado(org_key, proyecto, tipos, estados, iteraciones_consulta)
    total_coincidentes = await AzdoEsquemaItem.find(filtro).count()
    truncado = total_coincidentes > limite
    if truncado:
        docs = await _seleccionar_por_niveles(filtro, limite)
    else:
        docs = await AzdoEsquemaItem.find(filtro).sort("+azdo_id").limit(limite).to_list()
    items = [_esquema_item_a_nodo(doc) for doc in docs]
    await _recuperar_ancestros_sincronizados(org_key, proyecto, items)
    if truncado:
        await _asignar_hijos_pendientes(filtro, items)

    alguno = await AzdoEsquemaItem.find_one(
        {"org_key": org_key, "proyecto": proyecto}
    )
    sin_sincronizar = alguno is None
    ultima_sync = alguno.ultima_sync.isoformat() if alguno else None

    return {
        "proyecto": proyecto,
        "total": len(items),
        "total_coincidentes": total_coincidentes,
        "limite": limite,
        "truncado": truncado,
        "tipos_consultados": tipos,
        "iteraciones_aplicadas": iteraciones_consulta or [],
        "filtrado_por_squad": filtrado_por_squad,
        "origen": "sincronizado",
        "ultima_sync": ultima_sync,
        "sin_sincronizar": sin_sincronizar,
        "nodos": _construir_arbol(items),
    }


@router.get("/esquema/arbol", dependencies=[permiso("azure_devops.ver")])
async def esquema_arbol(
    target: str = "hitss",
    proyecto: str | None = None,
    tipos: str | None = None,
    area_path: str | None = None,
    iteration_path: str | None = None,
    estados: str | None = None,
    limite: int = 2000,
    origen: str = "sincronizado",
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    target = _normalizar_target(target)
    origen = _normalizar_origen(origen)
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, aplicacion_id = await _resolver_config_contexto(ctx, target, None, usuario_id_efectivo)

    if origen == "sincronizado":
        # El espejo ya sincronizado es compartido, no multi-tenant (ver
        # ``_resolver_org_key_compartido``): leerlo no exige PAT propio, solo
        # saber el org_key. Sin ``cfg`` propia, el proyecto debe venir
        # explícito porque no hay ``default_project`` de dónde tomarlo.
        org_key = (
            normalizar_org_key(cfg.org_url)
            if cfg
            else await _resolver_org_key_compartido(target)
        )
        if not org_key:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
        proyecto_resuelto = await _resolver_proyecto_esquema(proyecto, cfg)
        limite = min(limite, 5000)
        tipos_consultados = _separar_csv(tipos)
        estados_consultados = _separar_csv(estados)
        iteraciones_permitidas = await _iteraciones_permitidas_contexto(ctx)
        iteraciones_consulta, filtrado_por_squad = _resolver_iteraciones_consulta(
            iteraciones_permitidas,
            iteration_path,
            proyecto_resuelto,
        )
        return await _esquema_arbol_sincronizado(
            org_key,
            proyecto_resuelto,
            tipos_consultados,
            estados_consultados,
            iteraciones_consulta,
            filtrado_por_squad,
            limite,
        )

    if not cfg:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    proyecto_resuelto = await _resolver_proyecto_esquema(proyecto, cfg)
    limite = min(limite, 5000)
    tipos_consultados = _separar_csv(tipos)
    estados_consultados = _separar_csv(estados)
    iteraciones_permitidas = await _iteraciones_permitidas_contexto(ctx)
    iteraciones_consulta, filtrado_por_squad = _resolver_iteraciones_consulta(
        iteraciones_permitidas,
        iteration_path,
        proyecto_resuelto,
    )

    svc = await _crear_servicio_desde_config(cfg)
    try:
        if not tipos_consultados:
            tipos_consultados = await _tipos_esquema_activos(cfg, svc, proyecto_resuelto)
            if not tipos_consultados:
                logger.warning(
                    "No se pudo determinar ningún tipo de work item para el proyecto "
                    "(proyecto=%s, aplicacion_id=%s); se consultará el esquema sin "
                    "filtro de tipo.",
                    proyecto_resuelto,
                    aplicacion_id,
                )
        items, truncado = await svc.obtener_work_items_esquema(
            proyecto_resuelto,
            tipos_consultados,
            area_path=area_path,
            iteration_paths=iteraciones_consulta,
            estados=estados_consultados or None,
            limite=limite,
        )
        return {
            "proyecto": proyecto_resuelto,
            "total": len(items),
            "total_coincidentes": len(items),
            "limite": limite,
            "truncado": truncado,
            "tipos_consultados": tipos_consultados,
            "iteraciones_aplicadas": iteraciones_consulta or [],
            "filtrado_por_squad": filtrado_por_squad,
            "origen": "vivo",
            "ultima_sync": None,
            "sin_sincronizar": False,
            "nodos": _construir_arbol(items),
        }
    except (RuntimeError, httpx.HTTPError) as exc:
        raise _mapear_error_esquema(exc, proyecto_resuelto) from exc


@router.get("/esquema/hijos", dependencies=[permiso("azure_devops.ver")])
async def esquema_hijos(
    padre_id: int,
    offset: int = Query(0, ge=0),
    target: str = "hitss",
    proyecto: str | None = None,
    tipos: str | None = None,
    estados: str | None = None,
    iteration_path: str | None = None,
    origen: str = "sincronizado",
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    """Hijos directos de ``padre_id`` en el espejo (carga perezosa del árbol).

    Aplica los mismos filtros y el mismo control de iteraciones por squad que
    ``/esquema/arbol``. Devuelve como máximo ``_MAX_HIJOS_ESQUEMA`` hijos.
    """
    target = _normalizar_target(target)
    origen = _normalizar_origen(origen)
    if origen != "sincronizado":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Este endpoint solo admite origen=sincronizado.",
        )
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _ = await _resolver_config_contexto(ctx, target, None, usuario_id_efectivo)
    org_key = (
        normalizar_org_key(cfg.org_url) if cfg else await _resolver_org_key_compartido(target)
    )
    if not org_key:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    proyecto_resuelto = await _resolver_proyecto_esquema(proyecto, cfg)
    iteraciones_consulta, _ = _resolver_iteraciones_consulta(
        await _iteraciones_permitidas_contexto(ctx),
        iteration_path,
        proyecto_resuelto,
    )
    filtro = _filtro_esquema_sincronizado(
        org_key,
        proyecto_resuelto,
        _separar_csv(tipos),
        _separar_csv(estados),
        iteraciones_consulta,
    )
    filtro_hijos = {**filtro, "parent_id": padre_id}
    total = await AzdoEsquemaItem.find(filtro_hijos).count()
    docs = (
        await AzdoEsquemaItem.find(filtro_hijos)
        .sort("+azdo_id")
        .skip(offset)
        .limit(_MAX_HIJOS_ESQUEMA)
        .to_list()
    )
    nodos = [_esquema_item_a_nodo(doc) for doc in docs]
    # Ninguno de sus hijos está cargado aún: pendientes = todos los que cumplan el filtro.
    await _asignar_hijos_pendientes(filtro, nodos)
    siguiente = offset + len(nodos)
    quedan = siguiente < total
    return {
        "padre_id": padre_id,
        "total": total,
        "truncado": quedan,
        "siguiente_offset": siguiente if quedan else None,
        "nodos": nodos,
    }


@router.post("/esquema/sync", dependencies=[permiso("azure_devops.editar")])
async def esquema_sync(
    background_tasks: BackgroundTasks,
    target: str = "hitss",
    proyecto: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    """Lanza en segundo plano la sincronización del espejo de esquema.

    Usa ``contexto_aplicacion`` (no ``contexto_escritura``): el usuario opera en
    modo consolidado y el espejo no es multi-tenant, así que no aplica el 409 de
    solo lectura. El control de acceso se mantiene con ``azure_devops.editar``.
    """
    target = _normalizar_target(target)
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, aplicacion_id = await _resolver_config_contexto(ctx, target, None, usuario_id_efectivo)
    if not cfg:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    proyecto_resuelto = await _resolver_proyecto_esquema(proyecto, cfg)
    svc = await _crear_servicio_desde_config(cfg)
    org_key = normalizar_org_key(cfg.org_url)

    try:
        tipos = await _tipos_esquema_activos(cfg, svc, proyecto_resuelto)
    except (RuntimeError, httpx.HTTPError) as exc:
        raise _mapear_error_esquema(exc, proyecto_resuelto) from exc

    log = await preparar_corrida(target, org_key, proyecto_resuelto, len(tipos))
    if log is None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Ya hay una sincronización de esquema en curso para este proyecto.",
        )
    assert log.id is not None

    background_tasks.add_task(
        ejecutar_sincronizacion_esquema,
        log.id,
        cfg.org_url,
        cfg.pat,
        target,
        proyecto_resuelto,
        tipos,
    )
    return {
        "estado": "en_curso",
        "proyecto": proyecto_resuelto,
        "iniciado_en": log.iniciado_en.isoformat(),
    }


@router.get("/esquema/sync/estado", dependencies=[permiso("azure_devops.ver")])
async def esquema_sync_estado(
    target: str = "hitss",
    proyecto: str | None = None,
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    """Estado de la última corrida de sincronización del espejo de esquema."""
    target = _normalizar_target(target)
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _aplicacion_id = await _resolver_config_contexto(ctx, target, None, usuario_id_efectivo)
    if not cfg:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    proyecto_resuelto = await _resolver_proyecto_esquema(proyecto, cfg)
    org_key = normalizar_org_key(cfg.org_url)

    log = await AzdoEsquemaSyncLog.find(
        AzdoEsquemaSyncLog.org_key == org_key,
        AzdoEsquemaSyncLog.proyecto == proyecto_resuelto,
    ).sort("-iniciado_en").first_or_none()

    if log is None:
        return {
            "estado": "nunca",
            "proyecto": proyecto_resuelto,
            "work_items": 0,
            "particiones_completadas": 0,
            "particiones_totales": 0,
            "iniciado_en": None,
            "finalizado_en": None,
            "error": None,
        }
    return {
        "estado": log.estado,
        "proyecto": proyecto_resuelto,
        "work_items": log.work_items,
        "particiones_completadas": log.particiones_completadas,
        "particiones_totales": log.particiones_totales,
        "iniciado_en": log.iniciado_en.isoformat() if log.iniciado_en else None,
        "finalizado_en": log.finalizado_en.isoformat() if log.finalizado_en else None,
        "error": log.error,
    }


_TIPOS_CON_HORAS = ("Task", "Bug")

# Solo las tareas en este estado cuentan para las horas (``completed_work``) del espejo.
# Único lugar donde se define; los demás estados (To Do, In Progress, Removed) se excluyen.
ESTADO_TAREA_CONTADA = "Done"

# Política de mes de las horas: la fecha efectiva de un ítem es ``fecha_fin``
# (FinishDate) si existe; si no, ``fecha_inicio`` (respaldo para datos del espejo
# aún sin re-sincronizar). Único lugar donde se define; usar estos helpers.


def _fecha_efectiva(doc: Any) -> datetime | None:
    """Fecha que define el mes de las horas: ``fecha_fin`` o, si falta, ``fecha_inicio``.

    Acepta un ``AzdoEsquemaItem`` o un dict crudo de Mongo.
    """
    if isinstance(doc, dict):
        return doc.get("fecha_fin") or doc.get("fecha_inicio")
    return getattr(doc, "fecha_fin", None) or getattr(doc, "fecha_inicio", None)


def _filtro_mes_efectivo(inicio: datetime, fin: datetime) -> dict[str, Any]:
    """Filtro Mongo equivalente a ``_fecha_efectiva`` dentro de [inicio, fin)."""
    rango = {"$gte": inicio, "$lt": fin}
    return {
        "$or": [
            {"fecha_fin": rango},
            {"fecha_fin": None, "fecha_inicio": rango},
        ]
    }


async def _descendientes_de_feature(
    org_key: str, feature_id: int, profundidad_maxima: int = 6
) -> list[AzdoEsquemaItem]:
    """BFS por ``parent_id`` desde una Feature hasta ``profundidad_maxima`` niveles."""
    nivel_ids = [feature_id]
    descendientes: list[AzdoEsquemaItem] = []
    for _nivel in range(profundidad_maxima):
        docs = await AzdoEsquemaItem.find(
            {"org_key": org_key, "parent_id": {"$in": nivel_ids}}
        ).to_list()
        if not docs:
            break
        descendientes.extend(docs)
        nivel_ids = [doc.azdo_id for doc in docs]
    return descendientes


@router.get("/esquema/horas-por-feature", dependencies=[permiso("asignaciones.ver")])
async def esquema_horas_por_feature(
    ids: str,
    target: str = "hitss",
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    """Horas de Tasks y Bugs Done descendientes de una o varias Features, por persona.

    Solo cuentan los ítems con ``estado == ESTADO_TAREA_CONTADA`` ("Done").

    Cada persona incluye ``meses`` y ``completed_por_mes`` (``completed_work`` por
    mes ``YYYY-MM`` de la fecha efectiva —``fecha_fin``, con respaldo a ``fecha_inicio``—;
    sin fecha se omiten del desglose, no del total).

    Lee del espejo sincronizado ``AzdoEsquemaItem`` (no consulta Azure DevOps en
    vivo). Exige ``asignaciones.ver`` en vez de ``azure_devops.ver`` como el
    resto de los endpoints de este archivo: el consumidor es la columna "Horas
    de Azure" de la vista de Asignaciones, no la administración de Azure DevOps,
    así que debe ser visible a quien ya puede ver Asignaciones.
    """
    target = _normalizar_target(target)
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _aplicacion_id = await _resolver_config_contexto(ctx, target, None, usuario_id_efectivo)
    org_key = (
        normalizar_org_key(cfg.org_url) if cfg else await _resolver_org_key_compartido(target)
    )
    if not org_key:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")

    feature_ids: list[int] = []
    for valor in _separar_csv(ids):
        try:
            feature_ids.append(int(valor))
        except ValueError:
            continue

    resultado: dict[str, list[dict]] = {str(feature_id): [] for feature_id in feature_ids}

    for feature_id in feature_ids:
        descendientes = await _descendientes_de_feature(org_key, feature_id)

        agregados: dict[str | None, dict[str, float]] = {}
        meses_por_persona: dict[str | None, set[str]] = {}
        completed_mes_por_persona: dict[str | None, dict[str, float]] = {}
        for doc in descendientes:
            if doc.tipo not in _TIPOS_CON_HORAS or doc.estado != ESTADO_TAREA_CONTADA:
                continue
            fecha_ef = _fecha_efectiva(doc)
            if fecha_ef:
                mes = fecha_ef.strftime("%Y-%m")
                meses_por_persona.setdefault(doc.asignado_a, set()).add(mes)
                por_mes = completed_mes_por_persona.setdefault(doc.asignado_a, {})
                por_mes[mes] = por_mes.get(mes, 0.0) + doc.completed_work
            acumulado = agregados.setdefault(
                doc.asignado_a,
                {"original_estimate": 0.0, "completed_work": 0.0, "remaining_work": 0.0},
            )
            acumulado["original_estimate"] += doc.original_estimate
            acumulado["completed_work"] += doc.completed_work
            acumulado["remaining_work"] += doc.remaining_work

        resultado[str(feature_id)] = [
            {
                "email": email,
                **horas,
                "meses": sorted(meses_por_persona.get(email, set())),
                "completed_por_mes": dict(
                    sorted(completed_mes_por_persona.get(email, {}).items())
                ),
            }
            for email, horas in agregados.items()
        ]

    return resultado


_PATRON_MES = re.compile(r"^\d{4}-\d{2}$")


@router.get("/esquema/horas-por-persona", dependencies=[permiso("asignaciones.ver")])
async def esquema_horas_por_persona(
    mes: str,
    target: str = "hitss",
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> list[dict]:
    """Horas del mes (``completed_work`` por fecha efectiva: ``fecha_fin``, con respaldo
    a ``fecha_inicio``) de TODAS las Tasks y Bugs en estado Done (``ESTADO_TAREA_CONTADA``)
    de la org, agrupadas por persona y desglosadas por Feature ancestro.

    No depende de que la tarea cuelgue de una Feature: se sube por ``parent_id``
    (hasta 7 niveles) y las que no tienen ancestro Feature van a ``feature_id`` null.
    Lee del espejo ``AzdoEsquemaItem``; ordenado por ``completed_work`` desc.
    """
    inicio, fin = _rango_mes(mes)
    org_key = await _org_key_esquema(ctx, usuario, target, usuario_id)
    return await _horas_por_persona_mes(org_key, inicio, fin)


def _rango_mes(mes: str) -> tuple[datetime, datetime]:
    """Valida ``YYYY-MM`` y devuelve el rango [inicio, fin) del mes."""
    if not _PATRON_MES.match(mes):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "mes debe tener formato YYYY-MM.")
    anio, num_mes = int(mes[:4]), int(mes[5:])
    if not 1 <= num_mes <= 12:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "mes debe tener formato YYYY-MM.")
    return datetime(anio, num_mes, 1), datetime(anio + (num_mes == 12), num_mes % 12 + 1, 1)


async def _org_key_esquema(
    ctx: ContextoAplicacion, usuario: Usuario, target: str, usuario_id: str | None
) -> str:
    """Resuelve el ``org_key`` del espejo para el target/usuario indicados."""
    target = _normalizar_target(target)
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _aplicacion_id = await _resolver_config_contexto(ctx, target, None, usuario_id_efectivo)
    org_key = (
        normalizar_org_key(cfg.org_url) if cfg else await _resolver_org_key_compartido(target)
    )
    if not org_key:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")
    return org_key


async def _cargar_nodos_y_resolutor(
    org_key: str,
) -> tuple[dict[int, tuple[int | None, str, str]], Callable[[int | None], int | None]]:
    """Carga mínima de la org y función que resuelve la Feature ancestro (≤8 saltos)."""
    coleccion = AzdoEsquemaItem.get_pymongo_collection()
    nodos: dict[int, tuple[int | None, str, str]] = {}
    async for d in coleccion.find(
        {"org_key": org_key},
        {"azdo_id": 1, "parent_id": 1, "tipo": 1, "titulo": 1, "_id": 0},
    ):
        nodos[d["azdo_id"]] = (d.get("parent_id"), d.get("tipo", ""), d.get("titulo", ""))

    cache: dict[int, int | None] = {}

    def feature_de(azdo_id: int | None) -> int | None:
        actual = azdo_id
        recorrido: list[int] = []
        resultado: int | None = None
        for _nivel in range(8):
            if actual is None or actual not in nodos:
                break
            if actual in cache:
                resultado = cache[actual]
                break
            recorrido.append(actual)
            padre, tipo, _titulo = nodos[actual]
            if tipo == "Feature":
                resultado = actual
                break
            actual = padre
        for visitado in recorrido:
            cache.setdefault(visitado, resultado)
        return resultado

    return nodos, feature_de


@router.get("/esquema/tareas-por-persona", dependencies=[permiso("asignaciones.ver")])
async def esquema_tareas_por_persona(
    mes: str,
    email: str,
    feature_id: int | None = None,
    sin_feature: bool = False,
    target: str = "hitss",
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> list[dict]:
    """Tasks y Bugs Done de una persona en el mes (misma base que ``horas-por-persona``).

    ``feature_id`` limita a las tareas bajo esa Feature; ``sin_feature=true`` a las
    que no tienen Feature ancestro; sin ninguno, todas las del correo en el mes.
    Ordenado por fecha efectiva (``fecha_fin``, respaldo ``fecha_inicio``) desc y
    ``azdo_id`` desc.
    """
    inicio, fin = _rango_mes(mes)
    correo = email.strip().lower()
    if not correo:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "email es obligatorio.")
    org_key = await _org_key_esquema(ctx, usuario, target, usuario_id)
    nodos, feature_de = await _cargar_nodos_y_resolutor(org_key)

    salida: list[tuple[str, dict]] = []
    async for t in AzdoEsquemaItem.get_pymongo_collection().find(
        {
            "org_key": org_key,
            "tipo": {"$in": list(_TIPOS_CON_HORAS)},
            "estado": ESTADO_TAREA_CONTADA,
            **_filtro_mes_efectivo(inicio, fin),
            "$expr": {"$eq": [{"$toLower": {"$trim": {"input": "$asignado_a"}}}, correo]},
        },
        {"_id": 0},
    ):
        fid = feature_de(t.get("parent_id"))
        if feature_id is not None and fid != feature_id:
            continue
        if sin_feature and fid is not None:
            continue
        fecha = t.get("fecha_inicio")
        fecha_fin = t.get("fecha_fin")
        fecha_ef = _fecha_efectiva(t)
        salida.append(
            (
                fecha_ef.isoformat() if fecha_ef else "",
                {
                    "azdo_id": t["azdo_id"],
                    "titulo": t.get("titulo", ""),
                    "tipo": t.get("tipo", ""),
                    "estado": t.get("estado"),
                    "completed_work": float(t.get("completed_work") or 0),
                    "original_estimate": float(t.get("original_estimate") or 0),
                    "remaining_work": float(t.get("remaining_work") or 0),
                    "fecha_inicio": fecha.isoformat() if fecha else None,
                    "fecha_fin": fecha_fin.isoformat() if fecha_fin else None,
                    "iteration_path": t.get("iteration_path", ""),
                    "url": t.get("url", ""),
                    "feature_id": fid,
                    "feature_titulo": (
                        nodos[fid][2] if fid is not None and fid in nodos else None
                    ),
                },
            )
        )
    # Dos pasadas estables: azdo_id desc y luego fecha efectiva desc (la fecha manda).
    salida.sort(key=lambda par: par[1]["azdo_id"], reverse=True)
    salida.sort(key=lambda par: par[0], reverse=True)
    return [item for _clave, item in salida]


async def _horas_por_persona_mes(org_key: str, inicio: datetime, fin: datetime) -> list[dict]:
    """Agrega horas del rango [inicio, fin) por persona y Feature ancestro.

    Solo cuenta Tasks/Bugs con ``estado == ESTADO_TAREA_CONTADA`` ("Done").
    """
    coleccion = AzdoEsquemaItem.get_pymongo_collection()
    # Una sola carga mínima de toda la org para resolver ancestros en memoria.
    nodos, feature_de = await _cargar_nodos_y_resolutor(org_key)

    personas: dict[str | None, dict[str, Any]] = {}
    async for t in coleccion.find(
        {
            "org_key": org_key,
            "tipo": {"$in": list(_TIPOS_CON_HORAS)},
            "estado": ESTADO_TAREA_CONTADA,
            **_filtro_mes_efectivo(inicio, fin),
        },
        {"azdo_id": 1, "parent_id": 1, "asignado_a": 1, "completed_work": 1, "_id": 0},
    ):
        bruto = t.get("asignado_a")
        email = bruto.strip().lower() if isinstance(bruto, str) and bruto.strip() else None
        horas = float(t.get("completed_work") or 0)
        feature_id = feature_de(t.get("parent_id"))
        persona = personas.setdefault(
            email, {"email": email, "completed_work": 0.0, "items": 0, "_f": {}}
        )
        persona["completed_work"] += horas
        persona["items"] += 1
        f = persona["_f"].setdefault(feature_id, {"completed_work": 0.0, "items": 0})
        f["completed_work"] += horas
        f["items"] += 1

    salida: list[dict] = []
    for persona in personas.values():
        por_feature = [
            {
                "feature_id": fid,
                "titulo": nodos[fid][2] if fid is not None and fid in nodos else None,
                "completed_work": round(f["completed_work"], 2),
                "items": f["items"],
            }
            for fid, f in persona.pop("_f").items()
        ]
        por_feature.sort(key=lambda x: x["completed_work"], reverse=True)
        persona["completed_work"] = round(persona["completed_work"], 2)
        persona["por_feature"] = por_feature
        salida.append(persona)
    salida.sort(key=lambda x: x["completed_work"], reverse=True)
    return salida


@router.get("/esquema/detalle-feature", dependencies=[permiso("asignaciones.ver")])
async def esquema_detalle_feature(
    id: int,
    target: str = "hitss",
    usuario_id: str | None = None,
    usuario: Usuario = Depends(usuario_actual),
    ctx: ContextoAplicacion = Depends(contexto_aplicacion),
) -> dict:
    """Desglose de horas trabajadas (``completed_work``) de una Feature, por
    Sprint y por Mes, a partir de sus Tasks y Bugs descendientes en estado Done
    (``ESTADO_TAREA_CONTADA``).

    Lee del espejo sincronizado ``AzdoEsquemaItem`` (no consulta Azure DevOps en
    vivo). Exige ``asignaciones.ver`` en vez de ``azure_devops.ver`` como el
    resto de los endpoints de este archivo: el consumidor es el modal "Detalle"
    de la columna "Horas de Azure" en la vista de Asignaciones, no la
    administración de Azure DevOps, así que debe ser visible a quien ya puede
    ver Asignaciones.
    """
    target = _normalizar_target(target)
    usuario_id_efectivo = await _usuario_id_efectivo(usuario, usuario_id)
    cfg, _aplicacion_id = await _resolver_config_contexto(ctx, target, None, usuario_id_efectivo)
    org_key = (
        normalizar_org_key(cfg.org_url) if cfg else await _resolver_org_key_compartido(target)
    )
    if not org_key:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sin configuración de Azure DevOps.")

    descendientes = await _descendientes_de_feature(org_key, id)

    por_sprint: dict[str, dict[str | None, float]] = {}
    por_mes: dict[str, dict[str | None, float]] = {}
    for doc in descendientes:
        if doc.tipo not in _TIPOS_CON_HORAS or doc.estado != ESTADO_TAREA_CONTADA:
            continue
        sprint = doc.iteration_path or "Sin sprint"
        por_sprint.setdefault(sprint, {})
        por_sprint[sprint][doc.asignado_a] = (
            por_sprint[sprint].get(doc.asignado_a, 0.0) + doc.completed_work
        )
        fecha_ef = _fecha_efectiva(doc)
        mes = fecha_ef.strftime("%Y-%m") if fecha_ef else "Sin fecha"
        por_mes.setdefault(mes, {})
        por_mes[mes][doc.asignado_a] = por_mes[mes].get(doc.asignado_a, 0.0) + doc.completed_work

    def _serializar(grupos: dict[str, dict[str | None, float]], clave_final: str) -> list[dict]:
        claves = sorted(clave for clave in grupos if clave != clave_final)
        if clave_final in grupos:
            claves.append(clave_final)
        salida = []
        for clave in claves:
            personas_ordenadas = sorted(
                grupos[clave].items(), key=lambda par: par[1], reverse=True
            )
            personas = [
                {"email": email, "horas": horas} for email, horas in personas_ordenadas
            ]
            salida.append(
                {
                    "clave": clave,
                    "total_horas": sum(grupos[clave].values()),
                    "personas": personas,
                }
            )
        return salida

    return {
        "por_sprint": _serializar(por_sprint, "Sin sprint"),
        "por_mes": _serializar(por_mes, "Sin fecha"),
    }
