; Part of the uninstaller. The app adds itself to what starts with Windows (src/main/lock.ts), so removing it
; takes that away again. An update runs the old uninstaller too, and must leave it as it is.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
  ${endIf}
!macroend
