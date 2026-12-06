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

  ; The person's data (profile, documents, jobs, applications, models) is kept on install and on
  ; every update (2026-12-05, before production: the 2026-11-29 "start fresh" wipe would erase each
  ; user's data at every update). Starting over is the app's own "Clear profile" / reset.
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\WebView2Loader.dll"
!macroend
