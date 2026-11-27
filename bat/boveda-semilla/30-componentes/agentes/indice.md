---
title: Índice de agentes
tags: [agentes, indice]
date: 2026-11-26
estado: activo
---

# Equipo de agentes (Claude Code)

Definiciones en el repo: `.claude/agents/*.md`. Esta nota resume cuándo usar cada uno.

| Agente | Cuándo usarlo |
|---|---|
| `frontend` | Cambios en `web/` (React/TS/Tailwind/Recharts); integra lo que deja Codex |
| `backend` | Cambios en `api/` y `scripts/` (FastAPI/Beanie); integra lo que deja Codex |
| `arquitectura` | Decisiones de estructura, ADRs y diagramas (skill `archify`) |
| `verificacion` | Revisar un cambio ya hecho; solo lee y reporta |
| `bitacora` | Registrar tareas en `docs/bitacora-actividades.xlsx` |
| `depuracion` | Bugs difíciles y reproducibles: hipótesis, bisección, causa raíz |

Detalle completo en `CLAUDE.md` del repositorio.
