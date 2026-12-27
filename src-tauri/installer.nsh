; Uninstalling WhatsInside leaves nothing behind: the guard's startup entry
; goes too. The history and backups in %LOCALAPPDATA%\WhatsInside stay,
; they are what lets people take changes back.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WhatsInside"
  ${EndIf}
!macroend
