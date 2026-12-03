!macro customInstall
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
