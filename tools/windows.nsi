Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID zlib
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "FileFunc.nsh"
!include "..\.local\payload.nsh"
!ifdef TEST_INSTALLATION
  !define NAME "EDEN Carbon Lifecycle QA"
!else
  !define NAME "EDEN Carbon"
!endif
!define BIN "app\EDEN Carbon.exe"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}"
!define WVKEY "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "${NAME} ${VERSION} x64"
OutFile "${OUTFILE}"
Var LayoutCode
Var PriorPayload
Var BackupSlot
Var InstalledVersion
Var SuggestedDir
InstallDir "$LOCALAPPDATA\Programs\${NAME}"
InstallDirRegKey HKCU "${UNKEY}" "InstallLocation"
Icon "..\src-tauri\icons\icon.ico"
UninstallIcon "..\src-tauri\icons\icon.ico"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "EDEN Carbon"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "EDEN Carbon x64 Setup (TEST)"
VIAddVersionKey "LegalCopyright" "EDEN Carbon contributors"
ShowInstDetails show
ShowUninstDetails show
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "$(Welcome)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "..\LICENSE"
!insertmacro MUI_PAGE_COMPONENTS
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE OfferSeparateDirectory
!insertmacro MUI_PAGE_DIRECTORY
Page custom Review
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${BIN}"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Italian"
LangString Welcome ${LANG_ITALIAN} "Versione di prova non firmata per Windows x64. Installa o ripara EDEN Carbon e il motore locale llama.cpp (MIT).$\r$\n$\r$\nServono Microsoft Edge WebView2 e Microsoft Visual C++ x64. Se mancano, puoi autorizzare il download da Microsoft e accettarne le condizioni. Potrebbero servire permessi di amministratore solo per i prerequisiti.$\r$\n$\r$\nInstallazione per utente. Nessun modello incluso. Chiudi EDEN Carbon prima di proseguire. Chat, note e modelli vengono conservati."
LangString Welcome ${LANG_ENGLISH} "Unsigned test build for Windows x64. Install or repair EDEN Carbon and the local llama.cpp engine (MIT).$\r$\n$\r$\nMicrosoft Edge WebView2 and Microsoft Visual C++ x64 are required. If missing, allow a download from Microsoft and review their terms. Only prerequisites may need administrator privileges.$\r$\n$\r$\nCurrent user only. No weights included. Close EDEN Carbon first. Chats, notes and models are kept."
LangString Desk ${LANG_ITALIAN} "Collegamento sul desktop"
LangString Desk ${LANG_ENGLISH} "Desktop shortcut"
LangString Light ${LANG_ENGLISH} "Light start shortcut in Start (after first launch)"
LangString Light ${LANG_ITALIAN} "Avvio leggero in Start (dopo il primo avvio)"
LangString LightInfo ${LANG_ENGLISH} "Open your default profile without loading a model or polling the GPU."
LangString LightInfo ${LANG_ITALIAN} "Apri il profilo predefinito senza caricare modelli o monitorare la GPU."
LangString LightKept ${LANG_ENGLISH} "The optional light shortcut could not be added. Existing shortcuts were kept."
LangString LightKept ${LANG_ITALIAN} "Impossibile aggiungere il collegamento leggero. I collegamenti esistenti sono stati conservati."
LangString Required ${LANG_ITALIAN} "App, motore e collegamento Start"
LangString Required ${LANG_ENGLISH} "Application, runtime and Start shortcut"
LangString Web ${LANG_ITALIAN} "WebView2 è necessario. Scaricare da Microsoft il programma di installazione (2 MB) e avviarlo? Scaricherà il runtime da Internet."
LangString Web ${LANG_ENGLISH} "WebView2 is required. Download and launch its installer (2 MB) from Microsoft? It will download the runtime."
LangString VC ${LANG_ITALIAN} "Manca Microsoft Visual C++ v14 x64. Scaricare da Microsoft e avviare il pacchetto da 19 MB? Potrebbe servire un amministratore."
LangString VC ${LANG_ENGLISH} "Microsoft Visual C++ v14 x64 is missing. Download and run the 19 MB package from Microsoft? May require an administrator."
LangString Failed ${LANG_ITALIAN} "Installazione sospesa. Se manca un prerequisito o il pacchetto è cambiato, installa la versione ufficiale Microsoft indicata nella guida e riprova."
LangString Failed ${LANG_ENGLISH} "Setup stopped. For missing or changed packages install the official Microsoft prerequisite from the guide and retry."
LangString Locked ${LANG_ITALIAN} "Chiudi EDEN Carbon e riprova. Usa una cartella vuota oppure il percorso di installazione esistente. Verifica spazio e permessi."
LangString Locked ${LANG_ENGLISH} "Close EDEN Carbon and retry. Choose an empty folder or the existing installation path. Check disk space and permissions."
LangString OfferSeparate ${LANG_ENGLISH} "Setup cannot verify the backup folders in $INSTDIR against this version. All existing files will stay in place.$\r$\n$\r$\nUse this free folder instead?$\r$\n$SuggestedDir$\r$\n$\r$\nChoose No to select another empty folder."
LangString OfferSeparate ${LANG_ITALIAN} "Questa versione non può verificare le cartelle di backup in $INSTDIR. Tutti i file presenti resteranno al loro posto.$\r$\n$\r$\nVuoi usare questa cartella libera?$\r$\n$SuggestedDir$\r$\n$\r$\nScegli No per selezionare un’altra cartella vuota."
LangString PickSeparate ${LANG_ENGLISH} "Setup cannot verify the backup folders in $INSTDIR against this version. Choose another empty folder to keep all existing files in place."
LangString PickSeparate ${LANG_ITALIAN} "Questa versione non può verificare le cartelle di backup in $INSTDIR. Scegli un’altra cartella vuota per conservare i file presenti."
LangString Interrupted ${LANG_ENGLISH} "Setup cannot safely finish in $INSTDIR.$\r$\n$\r$\nClose EDEN. Leave eden-install.ini and Uninstall.exe in place. Never launch pending files. If these are local folders without links, back up the entire installation. Move an existing app.pending outside this folder and retry with the same installer. Only if app is verified intact, keep app.new and app.old outside this folder as backups before retrying. If app is missing, paths contain links or you are unsure, keep everything and ask for help."
LangString Interrupted ${LANG_ITALIAN} "Impossibile completare in sicurezza l'installazione in $INSTDIR.$\r$\n$\r$\nChiudi EDEN. Lascia al loro posto eden-install.ini e Uninstall.exe. Non avviare file in sospeso. Se le cartelle sono locali e senza collegamenti, copia l'intera installazione per sicurezza. Sposta l'eventuale app.pending fuori da questa cartella e riprova con lo stesso installer. Solo se hai verificato che app è integra, conserva app.new e app.old altrove prima di riprovare. Se app manca, ci sono collegamenti o hai dubbi, conserva tutto e chiedi assistenza."
LangString Recovered ${LANG_ENGLISH} "The verified app is back in $INSTDIR\app. Any second verified copy is preserved in app.pending. Setup stopped without launching the app. Run this same installer again to finish."
LangString Recovered ${LANG_ITALIAN} "La copia verificata è di nuovo in $INSTDIR\app. L'eventuale seconda copia verificata è conservata in app.pending. L'installazione si è fermata senza avviare l'app. Esegui di nuovo questo installer per terminare."
LangString Previous ${LANG_ENGLISH} "The previous build or edited files were preserved in $INSTDIR\app.previous-$BackupSlot. This backup will remain after uninstall."
LangString Previous ${LANG_ITALIAN} "La versione precedente o i file modificati sono conservati in $INSTDIR\app.previous-$BackupSlot. La copia resterà anche dopo la disinstallazione."
LangString UnsafeRemoval ${LANG_ENGLISH} "Removal stopped. Back up $INSTDIR and repair with the same installer first. Keep app, app.new, app.old, eden-install.ini and Uninstall.exe in place. Do not launch pending files."
LangString UnsafeRemoval ${LANG_ITALIAN} "Rimozione interrotta. Copia $INSTDIR per sicurezza ed esegui prima la riparazione con lo stesso installer. Lascia al loro posto app, app.new, app.old, eden-install.ini e Uninstall.exe. Non avviare i file in sospeso."
LangString Kept ${LANG_ITALIAN} "Chat, note e modelli conservati nella cartella dati dell’utente."
LangString Kept ${LANG_ENGLISH} "Chats, notes and models preserved in the user data directory."
LangString ReviewTitle ${LANG_ENGLISH} "Review installation"
LangString ReviewTitle ${LANG_ITALIAN} "Riepilogo installazione"
LangString ReviewInfo ${LANG_ENGLISH} "This unsigned test version installs for your account."
LangString ReviewInfo ${LANG_ITALIAN} "Questa versione di prova senza firma viene installata per il tuo utente."
LangString ReviewBody ${LANG_ENGLISH} "EDEN Carbon ${VERSION} and the local llama.cpp runtime (MIT) from ggml-org/llama.cpp. Includes CPU and Vulkan support.$\r$\n$\r$\nNo model weights or GPU drivers. Microsoft WebView2 and Visual C++ x64 are checked separately. Missing prerequisites need your approval and may require administrator access.$\r$\n$\r$\nData is stored separately and kept on uninstall. See THIRD_PARTY_NOTICES.md and licenses.txt in the app folder."
LangString ReviewBody ${LANG_ITALIAN} "EDEN Carbon ${VERSION} e il motore locale llama.cpp (MIT) da ggml-org/llama.cpp. Supporto per CPU e Vulkan.$\r$\n$\r$\nNessun modello o driver GPU incluso. Verifica separata di WebView2 e Visual C++ x64. I prerequisiti mancanti richiedono conferma ed eventuali privilegi amministrativi.$\r$\n$\r$\nLa disinstallazione conserva i tuoi dati. Licenze in THIRD_PARTY_NOTICES.md e licenses.txt nella cartella app."
Function Review
  !insertmacro MUI_HEADER_TEXT "$(ReviewTitle)" "$(ReviewInfo)"
  nsDialogs::Create 1018
  Pop $1
  StrCmp $1 error 0 +2
    Abort
  ${NSD_CreateLabel} 0 0 100% 110u "$(ReviewBody)"
  Pop $2
  ${NSD_CreateText} 0 118u 100% 13u "$INSTDIR"
  Pop $2
  SendMessage $2 ${EM_SETREADONLY} 1 0
  nsDialogs::Show
FunctionEnd
; Extract only the bundled verifier and its build-specific file list. Never
; use a program, script or manifest found at the installation destination.
!macro ExtractCheck failure
  ClearErrors
  InitPluginsDir
  IfErrors ${failure}
  File /oname=$PLUGINSDIR\prereq.exe "${HELPER}"
  IfErrors ${failure}
  File /oname=$PLUGINSDIR\payload-check.json "..\.local\payload-check.json"
  IfErrors ${failure}
!macroend
!macro CheckFiles mode failure
  ClearErrors
  SetOutPath "$PLUGINSDIR"
  IfErrors ${failure}
  StrCpy $R5 1
  ExecWait '"$PLUGINSDIR\prereq.exe" check "${VERSION}" ${mode} "$INSTDIR"' $R5
  IfErrors ${failure}
  StrCmp $R5 1 ${failure}
!macroend
; Interactive fresh installation only. A refusal returns to the directory
; page. The next page shows the chosen destination before setup proceeds.
; Never redirect a registered install or a silent invocation.
Function OfferSeparateDirectory
  IfSilent done
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  StrCmp $0 "" 0 done
  !insertmacro ExtractCheck done
  !insertmacro CheckFiles suggest done
  StrCmp $R5 201 noSlot
  ${If} $R5 >= 202
  ${AndIf} $R5 <= 233
    IntOp $R6 $R5 - 200
    StrCpy $SuggestedDir "$INSTDIR ($R6)"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$(OfferSeparate)" /SD IDNO IDYES accepted
    Abort
  ${EndIf}
  Goto done
accepted:
  StrCpy $INSTDIR "$SuggestedDir"
  Goto done
noSlot:
  MessageBox MB_ICONINFORMATION "$(PickSeparate)" /SD IDOK
  Abort
done:
  ClearErrors
FunctionEnd
!macro CheckOwner failure
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  StrCmp $0 "$INSTDIR" 0 ${failure}
  ReadRegStr $0 HKCU "${UNKEY}" "UninstallString"
  StrCmp $0 '"$INSTDIR\Uninstall.exe"' 0 ${failure}
  ReadRegStr $0 HKCU "${UNKEY}" "DisplayIcon"
  StrCmp $0 "$INSTDIR\${BIN}" 0 ${failure}
  ReadINIStr $InstalledVersion "$INSTDIR\eden-install.ini" "EDEN" "Version"
  StrCmp $InstalledVersion "" ${failure}
  ReadRegStr $0 HKCU "${UNKEY}" "DisplayVersion"
  StrCmp $0 "$InstalledVersion" 0 ${failure}
!macroend
!macro TestInterruption phase
  !ifdef TEST_INSTALLATION
    ReadEnvStr $0 "EDEN_QA_INSTALL_BREAK"
    ${If} $0 == "${phase}"
      SetErrorLevel 58
      Abort
    ${EndIf}
  !endif
!macroend
; MOVEFILE_WRITE_THROUGH only. No replacement, delayed action, copy or reboot.
!macro MoveDirectory source target failure
  StrCpy $3 "${source}"
  StrCpy $4 "${target}"
  StrCpy $R6 12
  ${Do}
    System::Call 'kernel32::MoveFileExW(w r3, w r4, i 8) i .r2'
    ${If} $2 == 1
      ${ExitDo}
    ${EndIf}
    IntOp $R6 $R6 - 1
    IntCmp $R6 0 ${failure}
    Sleep 140
  ${Loop}
!macroend
!macro LockInstaller
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\${NAME}.Setup") p .r9 ?e'
  Pop $8
  ${If} $9 == 0
  ${OrIf} $8 == 183
    SetErrorLevel 53
    Abort
  ${EndIf}
!macroend
Function .onInit
  !insertmacro LockInstaller
  SetShellVarContext current
  SetRegView 64
  ${IfNot} ${IsNativeAMD64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "Windows 10/11 x64" /SD IDOK
    SetErrorLevel 50
    Abort
  ${EndIf}
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  ${If} $0 != ""
    StrCpy $INSTDIR "$0"
  ${EndIf}
FunctionEnd
Function un.onInit
  !insertmacro LockInstaller
  SetShellVarContext current
  SetRegView 64
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  ${If} $0 != "$INSTDIR"
    SetErrorLevel 51
    Abort
  ${EndIf}
FunctionEnd
Function CheckWeb
  SetRegView 32
  ReadRegStr $1 HKLM "${WVKEY}" "pv"
  ${If} $1 == ""
  ${OrIf} $1 == "0.0.0.0"
    ReadRegStr $1 HKCU "${WVKEY}" "pv"
  ${EndIf}
  SetRegView 64
FunctionEnd
Function CheckVC
  StrCpy $1 ""
  ${DisableX64FSRedirection}
  ${If} ${FileExists} "$SYSDIR\vcruntime140.dll"
  ${AndIf} ${FileExists} "$SYSDIR\vcruntime140_1.dll"
  ${AndIf} ${FileExists} "$SYSDIR\msvcp140.dll"
    StrCpy $1 "ok"
  ${EndIf}
  ${EnableX64FSRedirection}
FunctionEnd
Function Dependencies
  Call CheckWeb
  ${If} $1 == ""
  ${OrIf} $1 == "0.0.0.0"
    MessageBox MB_YESNO|MB_ICONQUESTION "$(Web)" /SD IDNO IDNO deps_failed
    ExecWait '"$PLUGINSDIR\prereq.exe" webview' $0
    StrCmp $0 0 0 deps_failed
    Call CheckWeb
    StrCmp $1 "" deps_failed
    StrCmp $1 "0.0.0.0" deps_failed
  ${EndIf}
  Call CheckVC
  ${If} $1 == ""
    MessageBox MB_YESNO|MB_ICONQUESTION "$(VC)" /SD IDNO IDNO deps_failed
    ExecWait '"$PLUGINSDIR\prereq.exe" vc' $0
    StrCmp $0 0 0 deps_failed
    Call CheckVC
    StrCmp $1 "" deps_failed
  ${EndIf}
  Return
deps_failed:
  MessageBox MB_ICONSTOP "$(Failed)" /SD IDOK
  SetErrorLevel 52
  Abort
FunctionEnd
Section "$(Required)" Base
  SectionIn RO
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  ${If} $0 != ""
  ${AndIf} $0 != "$INSTDIR"
    Goto blocked
  ${EndIf}
  !insertmacro ExtractCheck interrupted
  !insertmacro CheckFiles probe interrupted
  StrCpy $LayoutCode $R5
  ${If} $LayoutCode == 3
    Goto blocked
  ${ElseIf} $LayoutCode == 0
    ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
    StrCmp $0 "" 0 interrupted
  ${ElseIf} $LayoutCode == 10
    !insertmacro CheckOwner interrupted
    ClearErrors
    FileOpen $4 "$INSTDIR\${BIN}" a
    IfErrors blocked
    FileClose $4
  ${ElseIf} $LayoutCode >= 20
  ${AndIf} $LayoutCode <= 23
    Goto recover
  ${Else}
    Goto interrupted
  ${EndIf}
  Call Dependencies
  ClearErrors
  CreateDirectory "$INSTDIR"
  IfErrors blocked
  !insertmacro CheckFiles probe interrupted
  StrCmp $R5 $LayoutCode 0 interrupted
  ; Atomic reservation, never merge the payload into an existing directory.
  StrCpy $3 "$INSTDIR\app.new"
  System::Call 'kernel32::CreateDirectoryW(w r3, p 0) i .r4'
  StrCmp $4 1 0 interrupted
  ClearErrors
  SetOverwrite off
  !insertmacro InstallApp
  SetOverwrite on
  IfErrors interrupted
  !insertmacro CheckFiles stage interrupted
  StrCpy $PriorPayload $R5
  ${If} $LayoutCode == 10
    !insertmacro CheckOwner interrupted
    ${If} $PriorPayload != 10
      ${If} $PriorPayload < 100
      ${OrIf} $PriorPayload > 131
        Goto interrupted
      ${EndIf}
    ${EndIf}
    !insertmacro TestInterruption staged
    !insertmacro MoveDirectory "$INSTDIR\app" "$INSTDIR\app.old" interrupted
    !insertmacro TestInterruption moved
  ${Else}
    StrCmp $PriorPayload 0 0 interrupted
  ${EndIf}
  !insertmacro MoveDirectory "$INSTDIR\app.new" "$INSTDIR\app" rollback
  !insertmacro TestInterruption switched
  !insertmacro CheckFiles switch interrupted
  StrCmp $R5 $LayoutCode 0 interrupted
  ${If} $LayoutCode == 10
    !insertmacro CheckOwner interrupted
  ${EndIf}
  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfErrors interrupted
  WriteIniStr "$INSTDIR\eden-install.ini" "EDEN" "Version" "${VERSION}"
  IfErrors interrupted
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${NAME} (Test)"
  IfErrors interrupted
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  IfErrors interrupted
  WriteRegStr HKCU "${UNKEY}" "Publisher" "EDEN Carbon contributors"
  IfErrors interrupted
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  IfErrors interrupted
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  IfErrors interrupted
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  IfErrors interrupted
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\${BIN}"
  IfErrors interrupted
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  IfErrors interrupted
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  IfErrors interrupted
  SectionGetSize ${Base} $5
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" $5
  IfErrors interrupted
  SetOutPath "$INSTDIR"
  IfErrors interrupted
  CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "$INSTDIR\${BIN}"
  IfErrors interrupted
  !insertmacro TestInterruption registered
  !insertmacro CheckFiles commit interrupted
  StrCmp $R5 $PriorPayload 0 interrupted
  !insertmacro CheckOwner interrupted
  StrCmp $InstalledVersion "${VERSION}" 0 interrupted
  ${If} $PriorPayload == 10
    ; A second exact comparison was just made after registration.
    ClearErrors
    !insertmacro DeleteApp "$INSTDIR\app.old"
    IfErrors interrupted
  ${ElseIf} $PriorPayload >= 100
    IntOp $BackupSlot $PriorPayload - 100
    !insertmacro MoveDirectory "$INSTDIR\app.old" "$INSTDIR\app.previous-$BackupSlot" interrupted
    DetailPrint "$(Previous)"
    MessageBox MB_ICONINFORMATION "$(Previous)" /SD IDOK
  ${EndIf}
  SetOutPath "$INSTDIR"
  Goto done

rollback:
  ; Even a same-process failure must pass the full recovery checks.
  StrCmp $LayoutCode 10 0 interrupted
  StrCpy $LayoutCode 21
recover:
  !insertmacro CheckOwner interrupted
  StrCmp $InstalledVersion "${VERSION}" 0 interrupted
  !insertmacro CheckFiles recover interrupted
  StrCmp $R5 $LayoutCode 0 interrupted
  ; 20 = old only, 21 = between moves, 22 = after switch, 23 = staged.
  ${If} $LayoutCode == 20
  ${OrIf} $LayoutCode == 21
    !insertmacro MoveDirectory "$INSTDIR\app.old" "$INSTDIR\app" interrupted
    ${If} $LayoutCode == 21
      !insertmacro CheckFiles recover interrupted
      StrCmp $R5 23 0 interrupted
      !insertmacro MoveDirectory "$INSTDIR\app.new" "$INSTDIR\app.pending" interrupted
    ${EndIf}
  ${ElseIf} $LayoutCode == 22
    !insertmacro MoveDirectory "$INSTDIR\app.old" "$INSTDIR\app.pending" interrupted
  ${ElseIf} $LayoutCode == 23
    !insertmacro MoveDirectory "$INSTDIR\app.new" "$INSTDIR\app.pending" interrupted
  ${Else}
    Goto interrupted
  ${EndIf}
  !insertmacro CheckFiles probe interrupted
  StrCmp $R5 10 0 interrupted
  DetailPrint "$(Recovered)"
  MessageBox MB_ICONINFORMATION "$(Recovered)" /SD IDOK
  SetErrorLevel 59
  Abort

interrupted:
  DetailPrint "$(Interrupted)"
  MessageBox MB_ICONSTOP "$(Interrupted)" /SD IDOK
  SetErrorLevel 57
  Abort
blocked:
  MessageBox MB_ICONSTOP "$(Locked)" /SD IDOK
  SetErrorLevel 53
  Abort
done:
SectionEnd
Section /o "$(Desk)"
  CreateShortcut "$DESKTOP\${NAME}.lnk" "$INSTDIR\${BIN}"
  WriteIniStr "$INSTDIR\eden-install.ini" "EDEN" "Desktop" "1"
SectionEnd
; Optional in the public installer. The isolated lifecycle tests also check
; the task arguments on a real link, without ever launching the application.
!ifdef TEST_INSTALLATION
Section "$(Light)"
!else
Section /o "$(Light)"
!endif
  StrCpy $3 "$SMPROGRAMS\${NAME} (Light).lnk"
  IfFileExists "$3" lightKept
  ClearErrors
  InitPluginsDir
  SetOutPath "$INSTDIR"
  CreateShortcut "$PLUGINSDIR\light.lnk" "$INSTDIR\${BIN}" "--light" "$INSTDIR\${BIN}" 0 SW_SHOWNORMAL "" "$(LightInfo)"
  IfErrors lightKept
  ; Publish an optional new link only. Do not overwrite any existing path.
  StrCpy $4 "$PLUGINSDIR\light.lnk"
  System::Call 'kernel32::MoveFileExW(w r4, w r3, i 10) i .r2'
  StrCmp $2 1 0 lightKept
  ClearErrors
  GetFileTime "$3" $0 $1
  IfErrors lightKept
  WriteRegStr HKCU "${UNKEY}" "LightShortcutTime" "$0-$1"
  Goto lightDone
lightKept:
  DetailPrint "$(LightKept)"
lightDone:
  ClearErrors
SectionEnd
Section "Uninstall"
  !insertmacro ExtractCheck unsafe
  !insertmacro CheckFiles remove unsafe
  StrCmp $R5 10 0 unsafe
  !insertmacro CheckOwner unsafe
  StrCmp $InstalledVersion "${VERSION}" 0 unsafe
  ClearErrors
  FileOpen $4 "$INSTDIR\${BIN}" a
  IfErrors locked
  FileClose $4
  ClearErrors
  !insertmacro DeleteApp "$INSTDIR\app"
  IfErrors unsafe
  Delete "$SMPROGRAMS\${NAME}.lnk"
  ; Preserve a link the user created or modified after installation.
  ReadRegStr $2 HKCU "${UNKEY}" "LightShortcutTime"
  StrCpy $3 "$SMPROGRAMS\${NAME} (Light).lnk"
  StrCmp $2 "" keepLight
  ClearErrors
  GetFileTime "$3" $0 $1
  IfErrors keepLight
  StrCmp "$0-$1" $2 0 keepLight
  Delete "$3"
keepLight:
  ClearErrors
  ReadINIStr $0 "$INSTDIR\eden-install.ini" "EDEN" "Desktop"
  ${If} $0 == "1"
    Delete "$DESKTOP\${NAME}.lnk"
  ${EndIf}
  Delete "$INSTDIR\eden-install.ini"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKCU "${UNKEY}"
  ; Never recurse. Backups and unmanaged files remain.
  RMDir "$INSTDIR"
  DetailPrint "$(Kept)"
  Goto done
unsafe:
  DetailPrint "$(UnsafeRemoval)"
  MessageBox MB_ICONSTOP "$(UnsafeRemoval)" /SD IDOK
  SetErrorLevel 57
  Abort
locked:
  MessageBox MB_ICONSTOP "$(Locked)" /SD IDOK
  SetErrorLevel 53
  Abort
done:
SectionEnd
