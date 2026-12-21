# Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
# SPDX-License-Identifier: MIT

"""Pasa el catálogo ``seguimiento_hitss_categorias`` a ``aplicacion_id="global"``.

El catálogo dejó de ser por aplicación: lo comparten todos los squads. Este script:

  * agrupa los documentos por nombre de categoría (``categoria``, sin distinguir la
    aplicación de origen);
  * por cada nombre conserva UN documento (prefiere el que ya es ``global``; si no hay,
    el que tenga ``ejemplo_real`` y, en empate, el más antiguo por ``_id``);
  * si el conservado tiene ``ejemplo_real`` vacío, toma el de otro duplicado;
  * elimina los demás duplicados y pasa el conservado a ``aplicacion_id="global"``.

Por defecto es DRY-RUN: imprime el plan y no modifica nada. Con ``--aplicar`` ejecuta.
Idempotente: tras aplicar, todo es ``global`` y sin duplicados, así que una segunda corrida
no encuentra nada que hacer. Los duplicados se borran ANTES de reasignar el conservado para
no chocar con el índice único ``(aplicacion_id, categoria)``.

Uso (MONGO_URL / MONGO_DB se leen del entorno o de ``api/.env``):
    python scripts/seguimiento_hitss_categorias_a_global.py             # dry-run
    python scripts/seguimiento_hitss_categorias_a_global.py --aplicar   # ejecuta
"""
from __future__ import annotations

import argparse
import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pymongo import MongoClient
from pymongo.database import Database

COLECCION = "seguimiento_hitss_categorias"
GLOBAL = "global"


def _leer_env() -> dict[str, str]:
    """Lee MONGO_URL / MONGO_DB: variables de entorno primero, luego ``api/.env``."""
    valores = {"MONGO_URL": "mongodb://localhost:27017", "MONGO_DB": "tecnoinsights_unificado"}
    ruta = Path(__file__).resolve().parent.parent / "api" / ".env"
    if ruta.is_file():
        for linea in ruta.read_text(encoding="utf-8").splitlines():
            linea = linea.strip()
            if not linea or linea.startswith("#") or "=" not in linea:
                continue
            clave, _, valor = linea.partition("=")
            if clave.strip() in valores:
                valores[clave.strip()] = valor.strip().strip('"').strip("'")
    for clave in valores:
        if os.environ.get(clave):
            valores[clave] = os.environ[clave]
    return valores


def planificar(docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Calcula el plan por nombre de categoría. Función pura.

    Devuelve una lista de acciones ``{categoria, conservar, eliminar, ejemplo_real,
    cambia_app, cambia_ejemplo}`` solo para los nombres que requieren algún cambio.
    """
    grupos: dict[str, list[dict[str, Any]]] = {}
    for d in docs:
        grupos.setdefault(d.get("categoria", ""), []).append(d)

    plan: list[dict[str, Any]] = []
    for nombre, grupo in sorted(grupos.items()):
        grupo = sorted(
            grupo,
            key=lambda d: (
                d.get("aplicacion_id") != GLOBAL,
                not (d.get("ejemplo_real") or "").strip(),
                str(d["_id"]),
            ),
        )
        conservado, resto = grupo[0], grupo[1:]
        ejemplo = conservado.get("ejemplo_real") or ""
        if not ejemplo.strip():
            ejemplo = next(
                (d["ejemplo_real"] for d in resto if (d.get("ejemplo_real") or "").strip()),
                ejemplo,
            )
        cambia_app = conservado.get("aplicacion_id") != GLOBAL
        cambia_ejemplo = ejemplo != (conservado.get("ejemplo_real") or "")
        if not (resto or cambia_app or cambia_ejemplo):
            continue
        plan.append(
            {
                "categoria": nombre,
                "conservar": conservado["_id"],
                "app_origen": conservado.get("aplicacion_id"),
                "eliminar": [(d["_id"], d.get("aplicacion_id")) for d in resto],
                "ejemplo_real": ejemplo,
                "cambia_app": cambia_app,
                "cambia_ejemplo": cambia_ejemplo,
            }
        )
    return plan


def migrar(db: Database, aplicar: bool = False) -> dict[str, Any]:
    """Calcula (y con ``aplicar`` ejecuta) el plan. Devuelve el resumen."""
    col = db[COLECCION]
    docs = list(col.find({}))
    plan = planificar(docs)
    if aplicar:
        ahora = datetime.now(UTC)
        for accion in plan:
            ids = [i for i, _ in accion["eliminar"]]
            if ids:
                col.delete_many({"_id": {"$in": ids}})
            col.update_one(
                {"_id": accion["conservar"]},
                {
                    "$set": {
                        "aplicacion_id": GLOBAL,
                        "ejemplo_real": accion["ejemplo_real"],
                        "actualizado_en": ahora,
                    }
                },
            )
    return {"aplicado": aplicar, "total": len(docs), "plan": plan}


def _imprimir(resumen: dict[str, Any]) -> None:
    prefijo = "" if resumen["aplicado"] else "[dry-run] "
    plan = resumen["plan"]
    print(f"{prefijo}Colección {COLECCION}: {resumen['total']} documento(s)")
    if not plan:
        print(f"{prefijo}Nada que hacer: ya es global y sin duplicados.")
    for a in plan:
        print(f"{prefijo}- '{a['categoria']}': conservar _id={a['conservar']}")
        if a["cambia_app"]:
            print(f"      aplicacion_id: '{a['app_origen']}' -> '{GLOBAL}'")
        if a["cambia_ejemplo"]:
            print("      ejemplo_real vacío: se toma el de un duplicado")
        for i, app in a["eliminar"]:
            print(f"      eliminar duplicado _id={i} (aplicacion '{app}')")
    if not resumen["aplicado"]:
        print("Dry-run: no se modificó nada. Use --aplicar para ejecutar.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--aplicar", action="store_true", help="Ejecuta los cambios.")
    args = parser.parse_args()
    env = _leer_env()
    cliente: MongoClient = MongoClient(env["MONGO_URL"])
    try:
        resumen = migrar(cliente[env["MONGO_DB"]], args.aplicar)
    finally:
        cliente.close()
    _imprimir(resumen)
    return 0


if __name__ == "__main__":
    sys.exit(main())
