# API — Sistema Integrado HITSS

Backend FastAPI + Beanie (MongoDB) de la plataforma unificada multi-aplicación.

## Arranque

```bash
python -m venv .venv
.venv\Scripts\pip install -e .
copy .env.example .env
.venv\Scripts\python -m uvicorn app.main:app --reload
```

- API: `http://localhost:8000`
- Documentación interactiva: `http://localhost:8000/docs`

## Estructura

```text
app/
├─ main.py            App FastAPI, lifespan, CORS, exception handlers globales,
│                      servido del frontend (SPA) en producción
├─ config.py          Configuración (variables de entorno / .env)
├─ db.py              Cliente pymongo.AsyncMongoClient + init_beanie()
├─ bootstrap.py       Crea la aplicación inicial y el superadmin
├─ errors.py          Jerarquía de excepciones de dominio (ver "Errores" abajo)
├─ documents/         Modelos Beanie (colecciones MongoDB)
├─ schemas/           DTOs Pydantic de entrada/salida
├─ security/          Hashing bcrypt, JWT y dependencias de rol/permiso (RBAC)
├─ middleware/        Resolución de la aplicación activa (multi-tenant)
├─ services/          Lógica de dominio (liquidación, ANS, state machine,
│                      Azure DevOps, provisión de aplicaciones, ...)
├─ repositories/      Acceso a datos especializado cuando un servicio lo
│                      necesita (hoy solo lo usa el servicio de soporte:
│                      `soporte_solicitudes_fabrica_repository.py`); el resto
│                      del backend consulta Beanie directamente desde `api/`
│                      o `services/`, no hay una capa de repositorio genérica
└─ api/               Routers REST (se agregan en `api/router.py`)
```

## Multi-aplicación

Toda petición a recursos operativos exige la cabecera `X-Aplicacion` con el código de la
aplicación. Los roles `superadmin` y `admin_app` pueden enviar `X-Aplicacion: __todas__`
para activar el **modo consolidado**: lectura de todas las aplicaciones autorizadas a la vez.

**El modo consolidado es de solo lectura.** Un endpoint operativo depende de una de estas
dos dependencias (`app/middleware/aplicacion.py`), nunca las mezcla:

- `contexto_aplicacion`: lectura; admite `__todas__`.
- `contexto_escritura`: cualquier escritura; **rechaza** `__todas__` con `409 Conflicto`
  ("El modo consolidado es de solo lectura; seleccione una aplicación concreta"). Un
  cliente que intente `POST`/`PUT`/`PATCH`/`DELETE` con `X-Aplicacion: __todas__` recibe
  ese 409, no un 4xx genérico.

Toda consulta operativa filtra además con `ctx.filtro()` (o `ctx.filtro_con_squad()`
para colecciones con un campo `squads` tipo lista, como `Persona`) — nunca se omite
`aplicacion_id` en una consulta sobre una colección que hereda de `DocumentoOperativo`.

## Identidad analítica y auditoría interna

`POST /api/auth/login` y `GET /api/auth/me` incluyen `id_analitico`: un UUID aleatorio
estable, distinto del ID MongoDB. La correspondencia protegida se guarda en
`identidades_analiticas`, con índice único por usuario; una edición simultánea de
la cuenta no cambia el seudónimo. No se modifica el JWT. El seudónimo sigue siendo
un dato personal vinculable internamente, no identidad anónima.

`RutaAuditada` registra mutaciones de actas, requerimientos/entregas, usuarios,
roles, configuración, importación y login, además de consultas administrativas,
consultas de actas/detalle de requerimiento y accesos a la resolución de identidad.
Los sondeos de `/auth/me`, dashboards y consultas de la propia lista de auditoría
no se registran. No inventa estados de aprobación/cierre de actas.

La colección `auditoria` conserva actor autenticado, seudónimo, recurso, ruta
plantilla, acción, resultado HTTP, duración, fecha UTC y aplicaciones **validadas**.
No guarda cuerpos, tokens, claves, contraseñas, búsquedas, mensajes de error ni
valores de configuración. La bitácora de dominio existente mantiene su historial
de cambios; esta auditoría no es un registro transaccional de todos los valores
antes/después. Las creaciones solo capturan el ID cuando la respuesta JSON lo
expone directamente; las importaciones y operaciones por lotes pueden no tener
un recurso individual.

Consultas, todas con `admin.auditoria.ver` (no concedido automáticamente a roles
base salvo el wildcard de superadmin):

- `GET /api/auditoria`: requiere `X-Aplicacion`; filtra por aplicaciones autorizadas,
  excluyendo también eventos consolidados que incluyen aplicaciones ajenas.
  Admite filtros de actor, seudónimo, recurso, acción, resultado, fechas y paginación.
- `GET /api/auditoria/plataforma`: solo superadmin; incluye administración global y
  fallos ocurridos antes de resolver un contexto autorizado.
- `GET /api/auditoria/identidad/{id_analitico}`: requiere `X-Aplicacion` y el permiso;
  solo resuelve cuentas pertenecientes al ámbito autorizado, salvo superadmin.
  No expone contraseñas ni tokens. Si la cuenta fue eliminada, devuelve 404.

No hay endpoints de edición o borrado de auditoría. El administrador de MongoDB
debe aplicar su propia política de retención, respaldos y permisos. Un fallo de
persistencia de auditoría se registra como `AUDITORIA_NO_PERSISTIDA` sin convertir
una escritura de negocio ya confirmada en 500: **no hay garantía transaccional**
entre la operación y el evento, ni cobertura de escrituras fuera de estos routers.
La auditoría no depende del consentimiento GA4 ni envía información a Google.

Pruebas focales: `pytest tests\test_analitica_auditoria.py tests\test_rbac.py
tests\test_aislamiento.py --no-cov`. En entornos compartidos, ejecutar con
`MONGO_URL=mongodb://localhost:27017` y un `MONGO_DB` único de pruebas (la
infraestructura de tests elimina esa base al iniciar y finalizar).
La configuración de GTM/GA4 y sus límites se documentan en
`docs/analitica-ga4.html` en la raíz del repositorio; el Measurement ID GA4 sigue
pendiente y no se ha publicado ninguna etiqueta desde el código.

## RBAC — cómo declarar el permiso de una ruta

Cada endpoint operativo protege su acceso con el permiso RBAC que corresponda del
catálogo (`app/security/rbac.py::PERMISOS_CATALOGO`). Se declara con el helper
`permiso(nombre)` de `app/security/deps.py`, nunca comprobando el permiso a mano
dentro del cuerpo del endpoint:

```python
from app.security.deps import permiso

@router.post("", response_model=RequerimientoOut)
async def crear(
    datos: RequerimientoIn,
    _: Usuario = permiso("requerimientos.crear"),
) -> RequerimientoOut:
    ...
```

O, si el permiso aplica a **todos** los métodos de una ruta (patrón habitual en `GET`
sin parámetro en la función):

```python
@router.get("", dependencies=[permiso("requerimientos.ver")])
async def listar(ctx: ContextoAplicacion = Depends(contexto_aplicacion)) -> ...:
    ...
```

`permiso(nombre)` es azúcar sobre `Depends(requiere_permiso(nombre))` — mismo objeto
`Depends` en tiempo de ejecución —, pero además dispara un efecto importante (ADR-0008
F4.2): **el permiso queda publicado como dato en el propio contrato OpenAPI**
(`x-permiso` en `/openapi.json`), no solo como código Python que hay que leer para
saber qué protege una ruta. Esto ocurre automáticamente para cualquier ruta que
dependa —directa o indirectamente— de `requiere_permiso`, incluso si en algún sitio
antiguo se sigue viendo `Depends(requiere_permiso(...))` en vez de `permiso(...)`: es
`app/api/router.py::sincronizar_permisos_openapi()` quien recorre el árbol de
dependencias real de cada ruta y hace la publicación, una vez, al montar `api_router`.
Del mismo modo, `_marcar_requiere_aplicacion()` publica `x-requiere-aplicacion` (si la
ruta depende de `contexto_aplicacion`/`contexto_escritura`).

Si el permiso combina más de uno con lógica OR (p. ej. "el usuario tiene A o B"), no
encaja en `permiso()` (que exige exactamente uno); se resuelve a mano con
`await tiene_permiso(usuario, "...")` dentro del cuerpo del endpoint — ver
`actualizar_detalle_ans_req` en `app/api/requerimientos.py` como referencia. Ese caso
queda fuera de la publicación automática en OpenAPI.

Si el permiso es nuevo, hay que darlo de alta en `PERMISOS_CATALOGO`
(`app/security/rbac.py`) **y** concederlo en los roles base que corresponda
(`ROLES_BASE`: `admin_app`, `viewer`; `superadmin` ya tiene todo vía `"*"`) — y avisar
para el espejo en el frontend (`RoleRoute permiso="..."` en `web/src/App.tsx`).

## Bloque «Horas para el siguiente año» de requerimientos

Permisos independientes publicados por `GET /api/roles/catalogo`:

- `requerimientos.horas_siguiente_anio.ver`: permite recibir los tres campos del bloque.
- `requerimientos.horas_siguiente_anio.editar`: permite escribirlos; no concede lectura.

Inicialmente ambos se conceden solo a `admin_app` y al wildcard de `superadmin`.
El bootstrap añade los dos permisos a `admin_app` existente únicamente si es un rol
de sistema, de forma idempotente y sin quitar otras concesiones ni tocar roles
personalizados. No concede `requerimientos.editar` general.

`PATCH /api/requerimientos/{codigo_req}/horas-siguiente-anio` exige únicamente el
permiso especial de edición y una aplicación concreta (`X-Aplicacion`); admite ID
Mongo o código, con búsqueda restringida al tenant. Cuerpo parcial, sin campos extra:

```json
{
  "horas_siguiente_anio": "12.75",
  "fecha_entrega_comprometida_siguiente_anio": "2027-06-01T00:00:00",
  "fecha_real_entrega_siguiente_anio": null
}
```

Horas: Decimal finito mayor o igual a cero, nullable. Fechas: datetime nullable.
Omitir conserva, `null` limpia y `{}` no cambia nada. Campos extra o valores inválidos
devuelven 422; consolidado devuelve 409; recurso de otro tenant devuelve 404.
No modifica ANS, fecha límite, horas estimadas, entregas ni liquidación.

Devuelve 200 con el requerimiento completo **saneado**, manteniendo `_id` y la
serialización JSON actuales: sin permiso especial de lectura se **omiten** los tres
campos, incluso si quien escribe tiene permiso general de lectura o edición.
La misma redacción se aplica al listado, detalle y mutaciones que devuelven el
documento (incluidas analista, Azure, transición y entregas), sin modificar MongoDB
para ocultar datos ni resolver permisos por cada documento del listado.

POST y PUT conservan sus permisos generales y además exigen el especial de edición
si incluyen explícitamente cualquiera de los tres campos, incluso `null` (403 si
falta). Un PUT que omite el bloque lo conserva. El frontend debe enviar el bloque
en formularios generales solo cuando tenga ambos permisos especiales; el editor
sin lectura puede usar PATCH, pero no recibe esos valores en la respuesta.

Los nuevos eventos de creación/edición registran nombres de campos modificados,
no valores del bloque, porque `/api/bitacora` tiene lectura independiente.
En `GET /api/bitacora`, sin el permiso especial de lectura, las descripciones de
eventos de requerimientos que contienen cualquiera de los tres labels anteriores
o nombres de campo en snake_case se sustituyen completas por
«Detalle restringido de horas para el siguiente año». Con permiso se conserva el
texto original. La comprobación se hace una vez por petición; solo cambia la
descripción de respuesta, no la metadata ni los eventos ordinarios. No se borran,
migran ni modifican registros históricos en MongoDB.
Tampoco es posible impedir que un usuario copie manualmente valores en texto libre.

Pruebas focales (PowerShell, desde `api/`; la infraestructura elimina la base):

```powershell
$env:MONGO_URL = 'mongodb://localhost:27017'
$env:MONGO_DB = 'test_hist_horas_' + [guid]::NewGuid().ToString('N')
pytest tests/test_requerimientos_horas_siguiente_anio.py tests/test_migracion_permisos_roles.py --no-cov
```

## Endpoints administrativos

- `GET /api/health`: disponibilidad de la API.
- `GET /api/admin/endpoints/catalogo`: catálogo vivo de toda la API (ADR-0008 F4.1),
  exige `admin.endpoints.ver`. Se deriva en caliente de `app.openapi()` —no de una
  lista escrita a mano—, así que no puede desincronizarse del código: por cada
  operación devuelve método, ruta, `operation_id`, módulo (del tag), resumen,
  parámetros, esquema del cuerpo, el permiso RBAC que exige, si requiere
  `X-Aplicacion`, y una clasificación de riesgo (`seguro`/`mutante`/`destructivo`).
  Se fusiona con el catálogo editable de notas de negocio (`EndpointAdmin`, colección
  `endpoints_admin`, gestionado con `GET/POST /api/admin/endpoints` y
  `PUT`/`DELETE /api/admin/endpoints/{endpoint_id}`), casando por método + ruta.
- `GET /api/requerimientos/{codigo_req}/diagnostico`: diagnóstico por código REQ o SC.
- `POST /api/requerimientos/{codigo_req}/reasignar-aplicacion?nueva_aplicacion={codigo}`:
  reasigna un requerimiento a otra aplicación desde modo consolidado.

## Azure DevOps HITSS/EPM

Los endpoints de `/api/azdo` aceptan `target=hitss|epm` para separar configuración,
prueba de conexión, descubrimiento de campos y espejo de esquema (`/api/azdo/esquema/*`). La sync
antigua por sprint (`POST /api/azdo/sync`) fue eliminada:

- `GET /api/azdo/config?target=hitss|epm`
- `PUT /api/azdo/config` con `target` en el cuerpo.
- `GET /api/azdo/test?target=hitss|epm`
- `GET /api/azdo/campos-requeridos?target=hitss|epm`

El inventario completo se consulta en la vista frontend **Administración de Endpoints**.

### Origen de la conexión (solo `azdo_config`)

La URL de la organización, el PAT y el proyecto por defecto se leen **únicamente** de la
colección `azdo_config` (lo que se guarda en la vista Azure DevOps), resueltos por
`app.services.azdo_sync.resolver_config` con prioridad usuario > squad > aplicación
(scopes `user` / `squad` / `app`, con sufijo `_epm` para el target EPM). El `usuario_id` de
la config de usuario es el id de la Persona (`persona_de_usuario`). `crear_servicio_azdo`
y `leer_config_azdo` aceptan `usuario_id` / `squad_id` opcionales y lanzan `ValueError`
(400) si falta URL o PAT. **Ya no se leen** las claves legacy de la colección
`configuracion` (`azdo_org_url`, `azdo_pat`, `azdo_sync_interval`, `azdo_default_project` y
sus equivalentes `azdo2_*`), ni se siembran al provisionar una aplicación. Para retirarlas
de una base existente (migrando antes a `azdo_config` lo que falte):

```bash
python scripts/limpiar_config_azdo_legacy.py                              # dry-run
python scripts/limpiar_config_azdo_legacy.py --aplicar --respaldo ./respaldos
```

El respaldo JSON contiene PAT en claro: es sensible.

## Integración externa (Power Automate) — patrón de API Keys

Cada endpoint bajo `/api/integracion/*` usa su **propia** API Key independiente
(header `X-API-Key`), nunca reutiliza la de otro endpoint. Al crear uno nuevo:

1. Agregar el campo en `app/config.py` (`Settings`) y su fallback en `get_settings()`
   (bloque `# Integración externa`).
2. Agregar la variable a `.env.example` **y también al `.env` real del entorno**
   (`.env` está en `.gitignore`, por lo que editar solo `.env.example` no habilita
   la clave en ejecución — hay que generar y pegar un valor real en `.env`).
3. Crear la función `_verificar_api_key_<nombre>` en `app/api/integracion.py`
   siguiendo el patrón de `_verificar_api_key_requerimientos`.
4. Documentar el nuevo endpoint en `ENDPOINTS` y agregar su formulario de prueba
   en `web/src/pages/AdminEndpoints.tsx` (sección "Probar integración de ...").

Claves actuales: `API_KEY` (entregas), `API_KEY_REQUERIMIENTOS`, `API_KEY_SOLICITUDES`,
`API_KEY_VACACIONES` (`POST /api/integracion/vacaciones`, ADR-0014). Esta última es la
**primera clave de integración con permiso de ESCRITURA** (descuenta horas en
Capacidades): custódiala y rótala como una credencial de escritura. Power Automate debe
reintentar solo ante 5xx/timeout; 422 y 409 son definitivos.

## Errores — códigos HTTP y contrato de respuesta

Manejo centralizado (ADR-0008 F2.6, `app/errors.py` + los `exception_handler` globales
de `app/main.py`): los routers y servicios lanzan una excepción de dominio con un
mensaje ya pensado para el usuario final, nunca arman ellos mismos el `JSONResponse`.
Toda respuesta de error tiene la misma forma:

```json
{ "detail": "mensaje seguro para mostrar al usuario", "error_id": null }
```

`error_id` es un UUID **solo** cuando el código es `>= 500` (para poder buscar el
traceback real en el log del servidor por ese id); en el resto de los casos es `null`
porque el `detail` ya es suficiente y no hubo nada inesperado que investigar.

| Código | Cuándo | Cómo se produce |
|---|---|---|
| `400` | Regla de negocio simple violada, o `ValueError` de un servicio no migrado a `ErrorDominio` todavía | `raise ErrorDominio("...")` (default), o `raise ValueError("...")` — hay un handler global que lo traduce igual |
| `401` | No autenticado: falta el JWT, es inválido/expiró, o falla una API Key de `/api/integracion/*` | `usuario_actual`, `_verificar_api_key_*` |
| `403` | RBAC: falta el permiso que exige la ruta; o la aplicación en `X-Aplicacion` no está entre las autorizadas del usuario | `requiere_permiso`/`permiso()`, `contexto_aplicacion` |
| `404` | El recurso no existe, o no es visible para la aplicación activa (nunca se distingue de "no autorizado" para no filtrar existencia entre tenants) | `raise NoEncontrado("...")` |
| `409` | La operación no es válida en el estado actual: modo consolidado en una escritura, clave duplicada, transición de estado inválida | `raise Conflicto("...")`, o un `HTTPException(status.HTTP_409_CONFLICT, ...)` puntual |
| `422` | La forma del payload es correcta pero el valor no existe en el dominio (p. ej. `aplicacion` inexistente en `/api/integracion/*`); o falla la validación automática de Pydantic (forma incorrecta) | `raise EntradaInvalida("...")`, o el 422 automático de FastAPI |
| `502` | Falla un sistema externo (Azure DevOps, OneDrive/SharePoint) | `raise ErrorIntegracion("...")` |
| `500` | Cualquier excepción no prevista | red de seguridad final (`exception_handler(Exception)`); siempre trae `error_id` |

`GET /api/azdo/test` es la única excepción deliberada: devuelve `200` con
`{"ok": false, "error": "..."}` porque su propósito *es* reportar el estado de la
conexión, no fallar la petición HTTP en sí.

## Pendiente

- Tabla de códigos HTTP: quedan casos de la auditoría original (ADR-0008 E3) sin
  cubrir con un código más específico (p. ej. `409` cuando falta configurar Azure
  DevOps, `504` ante un timeout real) — hoy esos casos caen en `502`/`400` genéricos.
- Envoltorio único de resultado parcial (`{"procesados", "fallidos", "errores"}` +
  `207`) para operaciones que hoy mezclan éxito y fracaso dentro de un `200`
  (`GET /requerimientos/{codigo}/liquidacion`, `POST /estimaciones/{id}/crear-tareas-*`).
