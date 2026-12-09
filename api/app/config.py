# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Configuración de la aplicación, leída de variables de entorno / archivo .env."""
from functools import lru_cache
from pathlib import Path

from pydantic import ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict

API_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = API_DIR / ".env"


def _leer_env_file(clave: str) -> str:
    if not ENV_FILE.exists():
        return ""
    prefijo = f"{clave}="
    for linea in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if linea.startswith(prefijo):
            return linea[len(prefijo):].strip().strip('"').strip("'")
    return ""


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
    )

    app_name: str = "Sistema Integrado HITSS"
    app_root_path: str = ""

    # MongoDB
    mongo_url: str = "mongodb://localhost:27017"
    mongo_db: str = "tecnoinsights_unificado"

    # Seguridad (JWT)
    # Sin valor por defecto a propósito (F0.5 / ADR-0008 S11): si falta en el
    # .env, el arranque debe fallar en vez de firmar tokens con una clave
    # pública y conocida.
    jwt_secret: str
    jwt_algoritmo: str = "HS256"
    jwt_expira_minutos: int = 480

    # Retención de eventos de uso (telemetría de pantallas); TTL de Mongo en días
    eventos_uso_retencion_dias: int = 400
    # Límite por usuario de eventos de uso aceptados por minuto
    eventos_uso_limite_por_minuto: int = 120
    # Tamaño máximo (bytes) del cuerpo de POST /auditoria/eventos-uso; si lo excede, 413
    eventos_uso_max_bytes: int = 32768
    # Cupo de interaction_id "nuevos" (fuera del catálogo conocido) por usuario y día
    eventos_uso_ids_nuevos_por_dia: int = 30
    # Máximo de días que puede abarcar una consulta de resumen-uso (por defecto: 90 días)
    resumen_uso_rango_max_dias: int = 400
    # Tope de filas por agregación de resumen-uso
    resumen_uso_max_filas: int = 5000

    # Auditoría de login (ip, user_agent, email_hmac): retención propia en días
    auditoria_login_retencion_dias: int = 180
    # Clave del HMAC del email intentado. Si está vacía se usa jwt_secret (rotar jwt_secret
    # invalidaría las huellas); definirla aparte evita acoplar ambos secretos.
    auditoria_hmac_secret: str = ""
    # Solo si la API corre detrás de un proxy inverso propio (IIS/ARR): usar el último
    # valor de X-Forwarded-For (el que añadió el proxy) como IP del cliente.
    auditoria_confiar_proxy: bool = False

    # CORS
    cors_origins: str = "http://localhost:5173"

    # Superadmin inicial
    superadmin_nombre: str = "Administrador"
    superadmin_email: str = "admin@hitss.com"
    # Sin valor por defecto a propósito (F0.5 / ADR-0008 S11): idem jwt_secret.
    superadmin_password: str

    # Integración externa (Power Automate, etc.)
    api_key: str = ""
    api_key_requerimientos: str = ""
    api_key_solicitudes: str = ""
    # Única clave de integración con permiso de ESCRITURA (descuenta vacaciones en Capacidades).
    api_key_vacaciones: str = ""

    # Aplicación inicial
    aplicacion_inicial_codigo: str = "epm-hitss"
    aplicacion_inicial_nombre: str = "EPM-HITSS"

    @property
    def cors_lista(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    try:
        # mypy no sabe que pydantic-settings completa jwt_secret y
        # superadmin_password desde variables de entorno / .env en runtime.
        settings = Settings()  # type: ignore[call-arg]
    except ValidationError as exc:
        campos = ", ".join(str(err["loc"][0]) for err in exc.errors())
        raise RuntimeError(
            "Configuración incompleta: faltan variables obligatorias en api/.env "
            f"({campos}). Copia api/.env.example a api/.env y define un valor real "
            "para cada una (nunca uses el valor de ejemplo en producción)."
        ) from exc
    if not settings.api_key:
        settings.api_key = _leer_env_file("API_KEY")
    if not settings.api_key_requerimientos:
        settings.api_key_requerimientos = _leer_env_file("API_KEY_REQUERIMIENTOS")
    if not settings.api_key_solicitudes:
        settings.api_key_solicitudes = _leer_env_file("API_KEY_SOLICITUDES")
    if not settings.api_key_vacaciones:
        settings.api_key_vacaciones = _leer_env_file("API_KEY_VACACIONES")
    return settings
