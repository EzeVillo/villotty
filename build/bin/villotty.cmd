@echo off
rem El comando `villotty` para CMD y PowerShell (Git Bash usa el script
rem `villotty` de al lado). Abre Villotty con una consola en la carpeta pedida
rem y, sin argumentos, en la carpeta actual. Si la app ya está abierta, suma
rem una pestaña en esa carpeta.
rem
rem Viaja en resources\bin; el instalador agrega esa carpeta al PATH del
rem usuario (build/installer.nsh). Con start la consola no espera a que la
rem app se cierre (desde un .cmd, CMD espera incluso a las apps de ventana).
rem La app resuelve las rutas relativas contra la carpeta de esta consola.
rem %%~fI es la ruta del ejecutable sin «..»; así no queda ninguna variable
rem en el entorno que heredan la app y sus consolas.
for %%I in ("%~dp0..\..\Villotty.exe") do (
  if "%~1"=="" (
    start "" "%%~fI" .
  ) else (
    start "" "%%~fI" %*
  )
)
