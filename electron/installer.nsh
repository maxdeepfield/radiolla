; Register Radiolla as an Open With candidate and as an option in Default Apps.
!macro registerRadiollaAudio EXT DESCRIPTION
  WriteRegStr SHELL_CONTEXT "Software\Classes\${APP_ID}.${EXT}" "" "${DESCRIPTION}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${APP_ID}.${EXT}\DefaultIcon" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr SHELL_CONTEXT "Software\Classes\${APP_ID}.${EXT}\Application" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${APP_ID}.${EXT}\Application" "ApplicationIcon" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr SHELL_CONTEXT "Software\Classes\${APP_ID}.${EXT}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${APP_ID}.${EXT}" ""
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}\Capabilities\FileAssociations" ".${EXT}" "${APP_ID}.${EXT}"
!macroend

!macro unregisterRadiollaAudio EXT
  ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\${APP_ID}.${EXT}\shell\open\command" ""
  ${if} $R0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${APP_ID}.${EXT}"
    DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\${APP_ID}.${EXT}"
  ${endif}
!macroend

!macro customInstall
  !insertmacro registerRadiollaAudio "mp3" "MP3 audio"
  !insertmacro registerRadiollaAudio "aac" "AAC audio"
  !insertmacro registerRadiollaAudio "m4a" "M4A audio"
  !insertmacro registerRadiollaAudio "wav" "WAV audio"
  !insertmacro registerRadiollaAudio "ogg" "Ogg audio"
  !insertmacro registerRadiollaAudio "flac" "FLAC audio"
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}\Capabilities" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}\Capabilities" "ApplicationDescription" "Play local audio files and internet radio in Radiolla"
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}\Capabilities" "ApplicationIcon" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "${APP_ID}" "${INSTALL_REGISTRY_KEY}\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  !insertmacro unregisterRadiollaAudio "mp3"
  !insertmacro unregisterRadiollaAudio "aac"
  !insertmacro unregisterRadiollaAudio "m4a"
  !insertmacro unregisterRadiollaAudio "wav"
  !insertmacro unregisterRadiollaAudio "ogg"
  !insertmacro unregisterRadiollaAudio "flac"
  ReadRegStr $R0 SHELL_CONTEXT "Software\RegisteredApplications" "${APP_ID}"
  ${if} $R0 == "${INSTALL_REGISTRY_KEY}\Capabilities"
    DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "${APP_ID}"
  ${endif}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
