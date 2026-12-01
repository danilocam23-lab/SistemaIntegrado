@echo off
setlocal enabledelayedexpansion
title Sistema Integrado HITSS - Publicar en IIS

echo.
echo  ============================================================
echo   Sistema Integrado HITSS - Publicacion en IIS
echo  ============================================================
echo.

REM -- Destino: PND, DLL o ACT ----------------------------------------
REM  Uso:  publicar-iis.bat          (muestra el menu)
REM        publicar-iis.bat PND      (configuracion actual, requiere administrador)
REM        publicar-iis.bat DLL      (C:\inetpub\SistemaIntegrado, requiere administrador)
REM        publicar-iis.bat ACT      (solo actualizar, SIN administrador)
set "DESTINO=%~1"
if /i "%DESTINO%"=="PND" goto :CFG_PND
if /i "%DESTINO%"=="DLL" goto :CFG_DLL
if /i "%DESTINO%"=="ACT" goto :CFG_ACT
echo   Elige el destino de publicacion:
echo.
echo     [1] PND - configuracion actual
echo               Sitio IIS_PRD, carpeta E:\IIS_PRD\Sistema Integrado
echo     [2] DLL - C:\inetpub\SistemaIntegrado
echo               Sitio Default Web Site
echo     [3] ACT - Solo actualizar (sin administrador)
echo               Misma carpeta que PND; no toca la configuracion de IIS
echo.
choice /c 123 /n /m "  Opcion (1/2/3): "
if errorlevel 3 goto :CFG_ACT
if errorlevel 2 goto :CFG_DLL
goto :CFG_PND

:CFG_PND
set "DESTINO=PND"
set "SITE_NAME=IIS_PRD"
set "APP_POOL=IIS_PRD"
set "PUBLISH_DIR=E:\IIS_PRD\Sistema Integrado"
REM Python base accesible por IIS (fuera de carpetas de usuario)
set "IIS_PYTHON_BASE=E:\Python313"
goto :CFG_COMUN

:CFG_ACT
REM Solo actualiza archivos de una instalacion ya configurada (sitio, pool, handler y
REM permisos existen). No necesita administrador; SITE_NAME es solo informativo.
set "DESTINO=ACT"
set "SITE_NAME=IIS_PRD"
set "APP_POOL=IIS_PRD"
set "PUBLISH_DIR=E:\IIS_PRD\Sistema Integrado"
set "IIS_PYTHON_BASE=E:\Python313"
goto :CFG_COMUN

:CFG_DLL
set "DESTINO=DLL"
set "SITE_NAME=Default Web Site"
set "APP_POOL=SistemaIntegrado"
set "PUBLISH_DIR=C:\inetpub\SistemaIntegrado"
REM Si C:\Python313 no existe, se usa el Python del PATH (instalado para todos los usuarios)
set "IIS_PYTHON_BASE=C:\Python313"
goto :CFG_COMUN

:CFG_COMUN
REM -- Permisos de administrador (solo PND y DLL: IIS, icacls y appcmd lo requieren) --
if /i not "%DESTINO%"=="ACT" (
    net session >nul 2>&1
    if !errorlevel! neq 0 (
        echo.
        echo  [ERROR] Este destino requiere ejecutar el script como Administrador.
        echo          Sin administrador usa la opcion 3: publicar-iis.bat ACT
        pause & exit /b 1
    )
)
set "APP_NAME=SistemaIntegrado"
set "SOURCE_DIR=%~dp0.."
set "APPCMD=%windir%\system32\inetsrv\appcmd.exe"
set "PYTHON_EXE=%PUBLISH_DIR%\api\.venv\Scripts\python.exe"
echo.
echo  Destino : %DESTINO%
echo  Sitio   : %SITE_NAME%
echo  Carpeta : %PUBLISH_DIR%
echo.

REM -- 1. Verificar Python --------------------------------------------
if /i "%DESTINO%"=="ACT" (
    echo  [1-2/8] Modo sin administrador: se omite la instalacion de Python y HttpPlatformHandler.
    where npm >nul 2>&1
    if !errorlevel! neq 0 (
        echo  [ERROR] Node.js/npm no encontrado.
        pause & exit /b 1
    )
    if not exist "%PYTHON_EXE%" (
        echo  [ERROR] No existe %PYTHON_EXE%
        echo          La primera publicacion requiere administrador: ejecuta la opcion 1 ^(PND^)
        echo          con una cuenta de administrador. Este modo solo actualiza.
        pause & exit /b 1
    )
    echo         OK
    goto :PASO3
)
echo  [1/8] Verificando Python...
set "BASE_PYTHON="
REM IIS necesita un Python fuera de C:\Users. Si falta, se instala ahi (ya somos admin).
REM Nota: al elevar, la consola puede correr con OTRA cuenta (p. ej. "intune"), que no
REM ve el Python instalado solo para el usuario normal.
if not exist "%IIS_PYTHON_BASE%\python.exe" (
    echo         No existe %IIS_PYTHON_BASE%\python.exe. Instalando Python 3.13 para todos los usuarios...
    set "PY_INST=%TEMP%\python-3.13-iis.exe"
    powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol='Tls12'; $ProgressPreference='SilentlyContinue'; Invoke-WebRequest 'https://www.python.org/ftp/python/3.13.17/python-3.13.17-amd64.exe' -OutFile '!PY_INST!'"
    if exist "!PY_INST!" (
        "!PY_INST!" /quiet InstallAllUsers=1 TargetDir="%IIS_PYTHON_BASE%" PrependPath=0 Include_test=0 Include_launcher=0 Shortcuts=0
        del "!PY_INST!" >nul 2>&1
    )
)
if exist "%IIS_PYTHON_BASE%\python.exe" (
    set "BASE_PYTHON=%IIS_PYTHON_BASE%\python.exe"
    echo         Usando Python IIS-accesible: %IIS_PYTHON_BASE%
) else (
    REM Respaldo: Python del PATH, ignorando el acceso directo de la Microsoft Store
    for /f "tokens=*" %%p in ('where python 2^>nul') do (
        if not defined BASE_PYTHON (
            echo %%p | find /i "WindowsApps" >nul
            if !errorlevel! neq 0 set "BASE_PYTHON=%%p"
        )
    )
    if not defined BASE_PYTHON (
        echo  [ERROR] Python no encontrado y no se pudo instalar en %IIS_PYTHON_BASE%.
        echo          Instala Python 3.11+ "para todos los usuarios" en esa carpeta.
        pause & exit /b 1
    )
    echo  [AVISO] Python en: !BASE_PYTHON!  ^(si esta en C:\Users IIS no tendra acceso^)
)

REM -- 2. Verificar Node, IIS y HttpPlatformHandler -------------------
echo  [2/8] Verificando Node.js, IIS y HttpPlatformHandler...
where npm >nul 2>&1 || (echo  [ERROR] Node.js/npm no encontrado. & pause & exit /b 1)
if not exist "%APPCMD%" (echo  [ERROR] IIS no detectado. & pause & exit /b 1)
set "HPH_OK=0"
"%APPCMD%" list modules /name:httpPlatformHandler >nul 2>&1 && set "HPH_OK=1"
if "!HPH_OK!"=="0" (
    where choco >nul 2>&1
    if !errorlevel! equ 0 (
        echo         HttpPlatformHandler no esta instalado. Instalando con Chocolatey...
        choco install httpplatformhandler --yes
        iisreset >nul 2>&1
        "%APPCMD%" list modules /name:httpPlatformHandler >nul 2>&1 && set "HPH_OK=1"
    )
)
if "!HPH_OK!"=="0" (
    REM Sin Chocolatey: MSI oficial v1.2 x64 (enlace de iis.net, redirige a download.microsoft.com)
    echo         HttpPlatformHandler no esta instalado. Descargando el instalador oficial...
    set "HPH_MSI=%TEMP%\httpPlatformHandler_amd64.msi"
    powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol='Tls12'; $ProgressPreference='SilentlyContinue'; Invoke-WebRequest 'https://go.microsoft.com/fwlink/?LinkId=690721' -OutFile '!HPH_MSI!'"
    if exist "!HPH_MSI!" (
        msiexec /i "!HPH_MSI!" /qn /norestart
        del "!HPH_MSI!" >nul 2>&1
        iisreset >nul 2>&1
        "%APPCMD%" list modules /name:httpPlatformHandler >nul 2>&1 && set "HPH_OK=1"
    )
)
if "!HPH_OK!"=="0" (
    echo  [ERROR] El modulo HttpPlatformHandler NO esta instalado en IIS.
    echo          Sin el, IIS responde "HTTP 500.19" al leer web.config.
    echo          Instalalo ^(choco install httpplatformhandler --yes^) o desde
    echo          https://www.iis.net/downloads/microsoft/httpplatformhandler
    echo          y ejecuta "iisreset"; luego vuelve a publicar.
    pause & exit /b 1
)
echo         OK

REM -- 3. Compilar el frontend ----------------------------------------
:PASO3
echo  [3/8] Compilando el frontend (Vite)...
pushd "%SOURCE_DIR%\web"
REM OneDrive puede dejar archivos de node_modules "solo en la nube". La consola de
REM administrador (otra cuenta) no puede descargarlos y vite falla con
REM "UNKNOWN: unknown error, read". Si los hay, se reinstala node_modules en local.
set "NUBE=0"
if exist node_modules (
    for /f %%n in ('powershell -NoProfile -Command "(Get-ChildItem node_modules -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Attributes -band 0x441000 }).Count"') do set "NUBE=%%n"
)
if not "!NUBE!"=="0" (
    echo         node_modules tiene !NUBE! archivos solo en la nube ^(OneDrive^). Reinstalando...
    rmdir /s /q node_modules
    mkdir node_modules
    attrib +P -U node_modules >nul 2>&1
)
REM npm ci (una sola vez) instala exactamente lo del lockfile y no lo reescribe,
REM a diferencia de npm install, que dejaba package-lock.json modificado y bloqueaba git pull.
call npm ci --silent
if %errorlevel% neq 0 (
    echo  [ERROR] npm ci fallo: package-lock.json probablemente esta desincronizado con package.json.
    echo          Corrigelo en el repositorio ^(npm install en una maquina de desarrollo y commit del lockfile^).
    popd & pause & exit /b 1
)
set "VITE_APP_BASE=/%APP_NAME%/"
call npm run build
if %errorlevel% neq 0 (echo  [ERROR] npm run build fallo. & popd & pause & exit /b 1)
popd
echo         [OK] Frontend compilado en web\dist

REM -- 4. Copiar archivos --------------------------------------------
echo  [4/8] Publicando archivos en %PUBLISH_DIR%...
REM Se compara pyproject.toml ANTES de copiar para saber si cambiaron las dependencias
set "DEPS_CAMBIO=1"
if /i "%DESTINO%"=="ACT" if exist "%PUBLISH_DIR%\api\pyproject.toml" (
    fc /b "%SOURCE_DIR%\api\pyproject.toml" "%PUBLISH_DIR%\api\pyproject.toml" >nul 2>&1
    if !errorlevel! equ 0 set "DEPS_CAMBIO=0"
)
if not exist "%PUBLISH_DIR%\api" mkdir "%PUBLISH_DIR%\api"
if not exist "%PUBLISH_DIR%\web\dist" mkdir "%PUBLISH_DIR%\web\dist"
if not exist "%PUBLISH_DIR%\logs" mkdir "%PUBLISH_DIR%\logs"

xcopy /E /I /Y /Q "%SOURCE_DIR%\api\app" "%PUBLISH_DIR%\api\app" >nul
if /i "%DESTINO%"=="ACT" if errorlevel 1 (
    echo  [ERROR] No se pudo copiar api\app a %PUBLISH_DIR%. Revisa tus permisos de escritura.
    pause & exit /b 1
)
copy /Y "%SOURCE_DIR%\api\pyproject.toml" "%PUBLISH_DIR%\api\pyproject.toml" >nul
if exist "%SOURCE_DIR%\api\README.md" copy /Y "%SOURCE_DIR%\api\README.md" "%PUBLISH_DIR%\api\README.md" >nul
xcopy /E /I /Y /Q "%SOURCE_DIR%\web\dist" "%PUBLISH_DIR%\web\dist" >nul
if exist "%SOURCE_DIR%\scripts" xcopy /E /I /Y /Q "%SOURCE_DIR%\scripts" "%PUBLISH_DIR%\scripts" >nul

if exist "%PUBLISH_DIR%\api\.env" (
    echo         [OK] .env conservado
    REM -- Agregar variables nuevas que falten en el .env de produccion --
    set "ENV_UPDATED=0"
    if exist "%SOURCE_DIR%\api\.env" (
        for /f "usebackq tokens=1 delims==" %%k in ("%SOURCE_DIR%\api\.env") do (
            set "VARNAME=%%k"
            if not "!VARNAME:~0,1!"=="#" if not "!VARNAME!"=="" (
                findstr /b /c:"!VARNAME!=" "%PUBLISH_DIR%\api\.env" >nul 2>&1
                if !errorlevel! neq 0 (
                    for /f "usebackq tokens=1,* delims==" %%a in ("%SOURCE_DIR%\api\.env") do (
                        if "%%a"=="!VARNAME!" (
                            echo.>>"%PUBLISH_DIR%\api\.env"
                            echo %%a=%%b>>"%PUBLISH_DIR%\api\.env"
                            echo         [+] Variable agregada: !VARNAME!
                            set "ENV_UPDATED=1"
                        )
                    )
                )
            )
        )
    )
    if "!ENV_UPDATED!"=="0" (
        echo         Sin variables nuevas
    )
) else if exist "%SOURCE_DIR%\api\.env" (
    copy /Y "%SOURCE_DIR%\api\.env" "%PUBLISH_DIR%\api\.env" >nul
) else (
    copy /Y "%SOURCE_DIR%\api\.env.example" "%PUBLISH_DIR%\api\.env" >nul
    echo         [INFO] .env creado desde .env.example - REVISA MONGO_URL y JWT_SECRET
)
echo         Archivos copiados

REM -- 5. Entorno virtual y dependencias -----------------------------
echo  [5/8] Configurando entorno virtual...
if /i "%DESTINO%"=="ACT" goto :P5_ACT
if not exist "%PYTHON_EXE%" (
    echo         Creando entorno virtual...
    "!BASE_PYTHON!" -m venv "%PUBLISH_DIR%\api\.venv"
    if %errorlevel% neq 0 (echo  [ERROR] No se pudo crear el venv. & pause & exit /b 1)
)
"%PYTHON_EXE%" -m pip install --quiet --upgrade pip >nul 2>&1
echo         Instalando dependencias...
"%PYTHON_EXE%" -m pip install --quiet "%PUBLISH_DIR%\api"
if %errorlevel% neq 0 (echo  [ERROR] Fallo la instalacion de dependencias. & pause & exit /b 1)
echo         [OK] Dependencias instaladas
goto :P5_VERIF

:P5_ACT
REM Modo ACT: no se crea el venv; pip solo si cambio pyproject.toml
if "!DEPS_CAMBIO!"=="1" (
    echo         pyproject.toml cambio: instalando dependencias...
    "%PYTHON_EXE%" -m pip install --quiet "%PUBLISH_DIR%\api"
    if !errorlevel! neq 0 goto :ERR_PIP_ACT
    echo         [OK] Dependencias instaladas
) else (
    echo         pyproject.toml sin cambios: se omite pip install
)

:P5_VERIF
echo         Verificando importacion de la aplicacion...
pushd "%PUBLISH_DIR%\api"
"%PYTHON_EXE%" -c "import app.main; print('OK')" >nul 2>&1
if %errorlevel% equ 0 goto :P5_OK
if /i "%DESTINO%"=="ACT" if "!DEPS_CAMBIO!"=="0" (
    echo         La importacion fallo: se intenta instalar dependencias...
    "%PYTHON_EXE%" -m pip install --quiet "%PUBLISH_DIR%\api"
    if !errorlevel! neq 0 (
        popd
        goto :ERR_PIP_ACT
    )
    "%PYTHON_EXE%" -c "import app.main; print('OK')" >nul 2>&1
    if !errorlevel! equ 0 goto :P5_OK
)
echo  [ERROR] La aplicacion no se puede importar:
"%PYTHON_EXE%" -c "import app.main"
popd & pause & exit /b 1

:P5_OK
popd
echo         [OK] Aplicacion verificada

REM -- 6. Generar web.config (desde deploy\web.config) ----------------
echo  [6/8] Generando web.config...
powershell -NoProfile -ExecutionPolicy Bypass -File "%SOURCE_DIR%\deploy\generar-webconfig.ps1" -Plantilla "%SOURCE_DIR%\deploy\web.config" -Destino "%PUBLISH_DIR%\web.config" -PublishDir "%PUBLISH_DIR%" -AppName "%APP_NAME%"
if %errorlevel% neq 0 (
    echo  [ERROR] No se pudo generar web.config.
    if /i "%DESTINO%"=="ACT" echo          Revisa que tengas permiso de escritura sobre %PUBLISH_DIR%.
    pause & exit /b 1
)
echo         [OK] web.config generado

REM -- 7. Configurar IIS ---------------------------------------------
echo  [7/8] Configurando IIS...
if /i "%DESTINO%"=="ACT" (
    echo         [INFO] Modo sin administrador: se omite la configuracion de IIS; la aplicacion
    echo                se reinicia al actualizar web.config.
    goto :PASO8
)
"%APPCMD%" list site /name:"%SITE_NAME%" >nul 2>&1
if %errorlevel% neq 0 (
    echo  [ERROR] No se pudo obtener el sitio %SITE_NAME% con appcmd.
    echo          Salida de appcmd list site ^(todos los sitios^):
    "%APPCMD%" list site
    echo.
    echo          - Si la salida es un error de acceso o aparece vacia, es un problema de permisos:
    echo            usa la opcion 3 ^(publicar-iis.bat ACT^), que no requiere administrador.
    echo          - Si la lista funciona y no incluye %SITE_NAME%, el sitio realmente no existe.
    pause & exit /b 1
)

"%APPCMD%" list apppool /name:"%APP_POOL%" >nul 2>&1
if %errorlevel% neq 0 (
    "%APPCMD%" add apppool /name:"%APP_POOL%" /managedRuntimeVersion:"" /managedPipelineMode:Integrated
)
"%APPCMD%" set apppool "%APP_POOL%" /managedRuntimeVersion:"" >nul 2>&1

"%APPCMD%" list app /app.name:"%SITE_NAME%/%APP_NAME%" >nul 2>&1
if %errorlevel% neq 0 (
    "%APPCMD%" add app /site.name:"%SITE_NAME%" /path:"/%APP_NAME%" /physicalPath:"%PUBLISH_DIR%"
) else (
    "%APPCMD%" set app "%SITE_NAME%/%APP_NAME%" /physicalPath:"%PUBLISH_DIR%" >nul
)
"%APPCMD%" set app "%SITE_NAME%/%APP_NAME%" /applicationPool:"%APP_POOL%" >nul

echo         Configurando permisos...
icacls "%PUBLISH_DIR%" /grant "IIS_IUSRS:(OI)(CI)RX" /T /Q >nul
icacls "%PUBLISH_DIR%" /grant "IIS AppPool\%APP_POOL%:(OI)(CI)RX" /T /Q >nul
icacls "%PUBLISH_DIR%\logs" /grant "IIS AppPool\%APP_POOL%:(OI)(CI)M" /T /Q >nul
for /f "tokens=2 delims== " %%v in ('findstr /i "^home" "%PUBLISH_DIR%\api\.venv\pyvenv.cfg" 2^>nul') do (
    icacls "%%v" /grant "IIS AppPool\%APP_POOL%:(OI)(CI)RX" /T /Q >nul 2>&1
)
echo         [OK] IIS configurado

REM -- Puerto 80 (solo destino DLL): asegurar un binding HTTP :80 ------
if /i "%DESTINO%"=="DLL" (
    "%APPCMD%" list site /name:"%SITE_NAME%" /text:bindings | findstr /c:":80:" >nul 2>&1
    if !errorlevel! neq 0 (
        echo         Agregando binding http :80 al sitio "%SITE_NAME%"...
        "%APPCMD%" set site /site.name:"%SITE_NAME%" /+bindings.[protocol='http',bindingInformation='*:80:']
        if !errorlevel! neq 0 echo  [AVISO] No se pudo agregar el binding :80. Puede estar en uso por otro sitio.
    ) else (
        echo         Binding http :80 ya existe
    )
)

"%APPCMD%" recycle apppool "%APP_POOL%" >nul 2>&1
"%APPCMD%" start site "%SITE_NAME%" >nul 2>&1

REM -- 8. Resumen ----------------------------------------------------
:PASO8
echo  [8/8] Listo.
for /f %%h in ('hostname') do set "HOST=%%h"
echo.
echo  ============================================================
echo   Publicacion completada
echo.
echo   URL:       http://!HOST!/%APP_NAME%
echo   Carpeta:   %PUBLISH_DIR%
echo   Logs:      %PUBLISH_DIR%\logs\stdout*.log
echo.
echo   RECUERDA:
echo    - El servicio de MongoDB debe estar corriendo (ver MONGO_URL en api\.env).
echo    - El superadmin y la aplicacion inicial se crean al primer arranque.
echo    - Credenciales iniciales: ver SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD en .env
echo    - Power Automate: revisa API_KEY en api\.env para integracion externa.
echo  ============================================================
echo.
start "" "http://!HOST!/%APP_NAME%"
pause
endlocal
exit /b 0

REM -- Error de pip en modo ACT ---------------------------------------
:ERR_PIP_ACT
echo  [ERROR] Fallo la instalacion de dependencias.
echo          Probablemente hay archivos .pyd bloqueados por el proceso en ejecucion.
echo          Recicla el grupo de aplicaciones desde el Administrador de IIS ^(o pidelo a
echo          infraestructura^) y vuelve a ejecutar: publicar-iis.bat ACT
pause & exit /b 1
