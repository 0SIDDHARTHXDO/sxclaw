!macro customInstall
  SetOutPath "$INSTDIR"
  File /oname=sxclaw-brand-v2.ico "${BUILD_RESOURCES_DIR}\icon.ico"
  ${If} ${FileExists} "$newDesktopLink"
    CreateShortCut "$newDesktopLink" "$appExe" "" "$INSTDIR\sxclaw-brand-v2.ico" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  ${EndIf}
  ${If} ${FileExists} "$newStartMenuLink"
    CreateShortCut "$newStartMenuLink" "$appExe" "" "$INSTDIR\sxclaw-brand-v2.ico" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  ${EndIf}
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  WriteRegStr SHCTX "Software\Classes\Directory\shell\SXCLAW" "" "Open with SXCLAW"
  WriteRegStr SHCTX "Software\Classes\Directory\shell\SXCLAW" "Icon" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr SHCTX "Software\Classes\Directory\shell\SXCLAW\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --open-folder "%1"'
  WriteRegStr SHCTX "Software\Classes\Directory\Background\shell\SXCLAW" "" "Open with SXCLAW"
  WriteRegStr SHCTX "Software\Classes\Directory\Background\shell\SXCLAW" "Icon" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr SHCTX "Software\Classes\Directory\Background\shell\SXCLAW\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --open-folder "%V\."'
!macroend

!macro customUnInstall
  DeleteRegKey SHCTX "Software\Classes\Directory\shell\SXCLAW"
  DeleteRegKey SHCTX "Software\Classes\Directory\Background\shell\SXCLAW"
!macroend
