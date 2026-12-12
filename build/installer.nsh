; Agregados al instalador NSIS de electron-builder (lo incluye solo desde build/).
;
; «Abrir con Villotty» en el menú del clic derecho de una carpeta, del fondo
; de una carpeta abierta y de un disco, como «Open Git Bash here». Abre una
; ventana nueva con las consolas en esa carpeta (ver src/core/launch.ts).
; Va en HKCU porque el instalador es por usuario. El desinstalador lo borra.
; En Windows 11 aparece en «Mostrar más opciones» (Shift+F10), como Git Bash.
;
; El texto sigue el idioma de Windows al instalar: el registro no se entera
; si después se cambia el idioma de la app.

!include LogicLib.nsh
!include WinMessages.nsh

; El comando `villotty` (resources\bin\villotty.cmd, y el script sin
; extensión para Git Bash): la carpeta va al PATH del usuario, en HKCU, como
; el comando `code` de VS Code. El desinstalador la saca.
;
; El PATH se edita con PowerShell y no con las cadenas de NSIS: las de NSIS
; tienen un largo máximo y un PATH más largo quedaría cortado. El valor se lee
; sin expandir (%USERPROFILE% queda como está) y se escribe como
; REG_EXPAND_SZ. Sólo saca o agrega la carpeta del comando (sin repetirla) y
; descarta las entradas vacías. La carpeta llega por una variable de entorno
; para no tener que escapar comillas. Si PowerShell falla, el PATH queda como
; estaba.
;
; Las consolas ya abiertas no ven el cambio: hay que abrir otra. Al terminar,
; el instalador abre la app a través del Explorador (ExecShellAsUser), que sí
; recibe el PATH nuevo con WM_SETTINGCHANGE.
!macro villottyCommandPath ACTION
  System::Call 'kernel32::SetEnvironmentVariable(t "VILLOTTY_BIN", t "$INSTDIR\resources\bin") i'
  System::Call 'kernel32::SetEnvironmentVariable(t "VILLOTTY_PATH", t "${ACTION}") i'
  nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment'); $$old = [string]$$k.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames); $$bin = $$env:VILLOTTY_BIN.TrimEnd('\'); $$parts = @($$old -split ';' | Where-Object { $$_ -ne '' -and $$_.TrimEnd('\') -ne $$bin }); if ($$env:VILLOTTY_PATH -eq 'add') { $$parts += $$bin }; $$new = $$parts -join ';'; if ($$new -ne $$old) { if ($$new -eq '') { $$k.DeleteValue('Path', $$false) } else { $$k.SetValue('Path', $$new, [Microsoft.Win32.RegistryValueKind]::ExpandString) } }"`
  Pop $0
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000
!macroend

!macro villottyFolderVerb KEY LABEL
  WriteRegStr HKCU "Software\Classes\${KEY}\shell\Villotty" "" "${LABEL}"
  WriteRegStr HKCU "Software\Classes\${KEY}\shell\Villotty" "Icon" '"$appExe",0'
  WriteRegStr HKCU "Software\Classes\${KEY}\shell\Villotty\command" "" '"$appExe" "%V"'
!macroend

!macro villottyFolderVerbs LABEL
  !insertmacro villottyFolderVerb "Directory" "${LABEL}"
  !insertmacro villottyFolderVerb "Directory\Background" "${LABEL}"
  !insertmacro villottyFolderVerb "Drive" "${LABEL}"
!macroend

!macro customInstall
  ; 0x0A es el idioma principal español (cualquier región).
  System::Call 'kernel32::GetUserDefaultUILanguage() i .r0'
  IntOp $0 $0 & 0x3FF
  ${If} $0 = 0x0A
    !insertmacro villottyFolderVerbs "Abrir con Villotty"
  ${Else}
    !insertmacro villottyFolderVerbs "Open with Villotty"
  ${EndIf}
  !insertmacro villottyCommandPath "add"
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\Directory\shell\Villotty"
  DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\Villotty"
  DeleteRegKey HKCU "Software\Classes\Drive\shell\Villotty"
  !insertmacro villottyCommandPath "remove"
!macroend
