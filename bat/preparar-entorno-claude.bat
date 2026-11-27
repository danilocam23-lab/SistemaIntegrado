@echo off
setlocal enabledelayedexpansion
title Sistema Integrado HITSS - Entorno Claude (graphify, plugins, boveda)

REM  ================================================================
REM  preparar-entorno-claude.bat
REM  Deja lista una maquina nueva para trabajar el repo con Claude Code.
REM  Es idempotente: se puede correr las veces que se quiera; solo
REM  instala o crea lo que falta y nunca sobrescribe notas existentes.
REM    1. Python 3.11+ real (ignora el acceso directo de la Microsoft Store)
REM    2. graphify (paquete PyPI "graphifyy") + skill /graphify en Claude
REM    3. Plugins de Claude Code: codex@openai-codex y figma@claude-plugins-official
REM       + skills de usuario: archify, design-taste-frontend, ui-ux-pro-max
REM    4. Boveda Obsidian en C:\SistemaIntegrado Boveda\SistemaIntegrado
REM       (estructura + plantillas desde bat\boveda-semilla)
REM  No requiere administrador (todo se instala para el usuario actual).
REM  Uso:  preparar-entorno-claude.bat          (con pausa final)
REM        preparar-entorno-claude.bat auto     (sin pausa; lo usa instalar-todo.bat)
REM  ================================================================

set "MODO=%~1"
set "BAT_DIR=%~dp0"
set "REPO_DIR=%BAT_DIR%.."
set "BOVEDA=C:\SistemaIntegrado Boveda\SistemaIntegrado"
set "SEMILLA=%BAT_DIR%boveda-semilla"
set "PY_USER=%LOCALAPPDATA%\Programs\Python\Python313"
set "ERRORES=0"

echo.
echo  ============================================================
echo   Sistema Integrado HITSS - Entorno Claude
echo  ============================================================
echo.

REM -- 1. Python 3.11+ ----------------------------------------------------
echo  [1/4] Python 3.11+...
set "PYEXE="
call :buscar_python
if not defined PYEXE (
    echo         No hay Python 3.11+. Instalando Python 3.13 para el usuario...
    where winget >nul 2>&1
    if !errorlevel! equ 0 (
        winget install -e --id Python.Python.3.13 --scope user --silent --accept-source-agreements --accept-package-agreements
    ) else (
        echo         [ERROR] winget no disponible. Instala Python desde https://www.python.org/downloads/windows/
    )
    call :buscar_python
)
if not defined PYEXE (
    echo         [ERROR] Python 3.11+ no disponible. Se omiten los pasos de graphify.
    set "ERRORES=1"
    goto :plugins
)
for /f "tokens=*" %%v in ('"!PYEXE!" --version 2^>^&1') do echo         %%v  ^(!PYEXE!^)

REM Asegurar que la carpeta de Python y sus Scripts esten en el PATH del usuario
for %%I in ("!PYEXE!") do set "PY_DIR=%%~dpI"
set "PY_DIR=!PY_DIR:~0,-1!"
powershell -NoProfile -Command ^
  "$d=@('!PY_DIR!\Scripts','!PY_DIR!'); $p=[Environment]::GetEnvironmentVariable('Path','User'); if(-not $p){$p=''}; foreach($x in $d){ if(($p -split ';') -notcontains $x){ $p=$x+';'+$p } }; [Environment]::SetEnvironmentVariable('Path',$p.TrimEnd(';'),'User')"
set "PATH=!PY_DIR!\Scripts;!PY_DIR!;%PATH%"

REM -- 2. graphify ---------------------------------------------------------
echo  [2/4] graphify...
"!PYEXE!" -m pip install --upgrade --quiet --disable-pip-version-check graphifyy
if !errorlevel! neq 0 (
    echo         [ERROR] No se pudo instalar graphifyy.
    set "ERRORES=1"
) else (
    "!PY_DIR!\Scripts\graphify.exe" install --platform claude >nul 2>&1
    echo         graphify instalado y skill /graphify registrada en Claude.
    if exist "%REPO_DIR%\graphify-out\graph.json" (
        echo         Grafo del repo presente: graphify-out\graph.json
    ) else (
        echo         [AVISO] No hay graphify-out\graph.json. En Claude ejecuta: /graphify .
    )
)

:plugins
REM -- 3. Plugins de Claude Code ------------------------------------------
echo  [3/4] Plugins de Claude Code...
where claude >nul 2>&1
if !errorlevel! neq 0 (
    echo         [ERROR] Claude Code no esta instalado. Ver https://claude.com/claude-code
    set "ERRORES=1"
    goto :skills
)
call claude plugin marketplace add openai/codex-plugin-cc >nul 2>&1
call claude plugin marketplace update claude-plugins-official >nul 2>&1
for %%P in (codex@openai-codex figma@claude-plugins-official) do (
    call claude plugin install %%P >nul 2>&1
    if !errorlevel! equ 0 (echo         %%P OK) else (echo         [AVISO] Revisa %%P con: claude plugin list)
)
where codex >nul 2>&1
if !errorlevel! neq 0 (
    echo         [AVISO] Falta el CLI de Codex: npm install -g @openai/codex  y luego  codex login
)

:skills
REM -- Skills de usuario (desde sus repos oficiales en GitHub) ------------
echo  [3b] Skills de usuario en %USERPROFILE%\.claude\skills...
set "SKILLS=%USERPROFILE%\.claude\skills"
set "TMP_SK=%TEMP%\sistema-integrado-skills"
if not exist "%SKILLS%" mkdir "%SKILLS%"
where git >nul 2>&1
if !errorlevel! neq 0 (
    echo         [AVISO] Sin git: no se pueden descargar las skills.
    goto :boveda
)
REM  formato: nombre-destino ^| repo ^| subcarpeta dentro del repo
for %%L in (
    "archify|tt-a1i/archify|archify"
    "design-taste-frontend|Leonxlnx/taste-skill|skills\taste-skill"
    "ui-ux-pro-max|nextlevelbuilder/ui-ux-pro-max-skill|.claude\skills\ui-ux-pro-max"
) do (
    for /f "tokens=1-3 delims=|" %%a in (%%L) do (
        if exist "%SKILLS%\%%a\SKILL.md" (
            echo         %%a ya instalada
        ) else (
            if exist "%TMP_SK%\%%a" rmdir /s /q "%TMP_SK%\%%a"
            git -c core.longpaths=true clone -q --depth 1 https://github.com/%%b.git "%TMP_SK%\%%a" >nul 2>&1
            if exist "%TMP_SK%\%%a\%%c\SKILL.md" (
                robocopy "%TMP_SK%\%%a\%%c" "%SKILLS%\%%a" /E /NFL /NDL /NJH /NJS /NP >nul
                echo         %%a instalada
            ) else (
                echo         [AVISO] No se pudo instalar %%a desde https://github.com/%%b
            )
        )
    )
)
if exist "%TMP_SK%" rmdir /s /q "%TMP_SK%"

:boveda
REM -- 4. Boveda Obsidian --------------------------------------------------
echo  [4/4] Boveda Obsidian...
for %%D in ("00-inbox" "10-arquitectura" "20-decisiones" "30-componentes" "30-componentes\agentes" "40-rendimiento" "90-generado" "90-generado\diagramas") do (
    if not exist "%BOVEDA%\%%~D" mkdir "%BOVEDA%\%%~D"
)
if exist "%SEMILLA%" (
    REM /XC /XN /XO: nunca sobrescribe archivos que ya existan en la boveda
    robocopy "%SEMILLA%" "%BOVEDA%" /E /XC /XN /XO /NFL /NDL /NJH /NJS /NP >nul
    echo         Boveda lista en %BOVEDA%
) else (
    echo         [AVISO] No se encontro bat\boveda-semilla; solo se crearon las carpetas.
)
if not exist "%BOVEDA%\.obsidian" (
    echo         Abre Obsidian ^> "Abrir carpeta como boveda" ^> %BOVEDA%
)

echo.
echo  ============================================================
if "!ERRORES!"=="0" (echo   Entorno Claude listo.) else (echo   Terminado con errores: revisa los mensajes de arriba.)
echo.
echo   Recuerda:
echo     - Si instalaste Python ahora, abre una consola nueva para el PATH.
echo     - Reinicia Claude Code para que cargue skills y plugins nuevos.
echo  ============================================================
echo.
if /i not "%MODO%"=="auto" pause
endlocal & exit /b %ERRORES%

REM ----------------------------------------------------------------------
REM  Busca un python.exe real de version 3.11 o superior y lo deja en PYEXE.
REM  El "python.exe" de WindowsApps es un acceso directo a la Store: se ignora.
REM ----------------------------------------------------------------------
:buscar_python
set "PYEXE="
for %%C in ("%PY_USER%\python.exe" "%ProgramFiles%\Python313\python.exe" "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" "%ProgramFiles%\Python312\python.exe" "%LOCALAPPDATA%\Programs\Python\Python311\python.exe" "%ProgramFiles%\Python311\python.exe") do (
    if not defined PYEXE if exist "%%~C" (
        "%%~C" -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>&1
        if !errorlevel! equ 0 set "PYEXE=%%~C"
    )
)
if defined PYEXE exit /b 0
for /f "delims=" %%P in ('where python 2^>nul') do (
    if not defined PYEXE (
        echo %%P | find /i "WindowsApps" >nul
        if !errorlevel! neq 0 (
            "%%P" -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>&1
            if !errorlevel! equ 0 set "PYEXE=%%P"
        )
    )
)
exit /b 0
