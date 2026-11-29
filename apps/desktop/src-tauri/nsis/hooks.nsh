!macro NSIS_HOOK_PREINSTALL
  ; EngineSupervisor now terminates all child node/browser processes cleanly on exit.
  ; Clean any stale engine directory before extracting updated resources.
  RMDir /r "$INSTDIR\engine"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Include WebView2Loader.dll next to the executable when dynamically linked (e.g. gnullvm toolchain)
  ; Path is relative to target/<profile>/nsis/<arch>/installer.nsi
  SetOutPath "$INSTDIR"
  File /nonfatal "..\..\WebView2Loader.dll"

  ; Start fresh on install/reinstall: wipe local DB and runtime state while preserving downloaded AI models
  Delete "$APPDATA\com.kaarjoo.desktop\kaarjoo.db"
  Delete "$APPDATA\com.kaarjoo.desktop\kaarjoo.db-wal"
  Delete "$APPDATA\com.kaarjoo.desktop\kaarjoo.db-shm"
  RMDir /r "$APPDATA\com.kaarjoo.desktop\sources"
  RMDir /r "$APPDATA\com.kaarjoo.desktop\exports"
  RMDir /r "$APPDATA\com.kaarjoo.desktop\screenshots"
  RMDir /r "$APPDATA\com.kaarjoo.desktop\browser-sessions"
  RMDir /r "$APPDATA\com.kaarjoo.desktop\browser_sessions"
  RMDir /r "$APPDATA\com.kaarjoo.desktop\embeddings"
  RMDir /r "$APPDATA\com.kaarjoo.desktop\logs"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\WebView2Loader.dll"
!macroend
