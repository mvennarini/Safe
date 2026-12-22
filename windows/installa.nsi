; Il programma d'installazione di Safe per Windows. Si installa per l'utente, senza chiedere i permessi di amministratore:
; in %LOCALAPPDATA%\Programs\Safe, con il collegamento nel menu Start e sul desktop e la voce in "App installate".
; I dati del caveau (in %APPDATA%\safe) restano anche se Safe si disinstalla.
; Lo costruisce windows/build.sh: makensis -DVERSIONE=... -DSORGENTE=... -DUSCITA=... -DICONA=... installa.nsi
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel user
ManifestDPIAware true

!include "MUI2.nsh"

Name "Safe"
OutFile "${USCITA}"
InstallDir "$LOCALAPPDATA\Programs\Safe"
BrandingText "Safe ${VERSIONE}"
VIProductVersion "${VERSIONE}.0"
VIAddVersionKey "ProductName" "Safe"
VIAddVersionKey "FileDescription" "Installa Safe"
VIAddVersionKey "FileVersion" "${VERSIONE}"
VIAddVersionKey "ProductVersion" "${VERSIONE}"
VIAddVersionKey "LegalCopyright" "Safe, AGPL-3.0-or-later"

!define MUI_ICON "${ICONA}"
!define MUI_UNICON "${ICONA}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\Safe.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Italian"
!insertmacro MUI_LANGUAGE "English"

!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Safe"

Section "Safe"
  ; Safe aperto tiene occupati i suoi file: si chiude prima di sostituirli
  nsExec::Exec '"$SYSDIR\taskkill.exe" /IM Safe.exe /F'
  Sleep 800
  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${SORGENTE}\*.*"
  WriteUninstaller "$INSTDIR\Disinstalla Safe.exe"
  CreateShortcut "$SMPROGRAMS\Safe.lnk" "$INSTDIR\Safe.exe"
  CreateShortcut "$DESKTOP\Safe.lnk" "$INSTDIR\Safe.exe"
  WriteRegStr HKCU "${UNINST}" "DisplayName" "Safe"
  WriteRegStr HKCU "${UNINST}" "DisplayVersion" "${VERSIONE}"
  WriteRegStr HKCU "${UNINST}" "Publisher" "Safe"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\Safe.exe"
  WriteRegStr HKCU "${UNINST}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\Disinstalla Safe.exe"'
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec '"$SYSDIR\taskkill.exe" /IM Safe.exe /F'
  Sleep 800
  Delete "$SMPROGRAMS\Safe.lnk"
  Delete "$DESKTOP\Safe.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST}"
SectionEnd
