${If} $xvUpdate == 1
  !insertmacro xvWrite "checking payload"
  IfFileExists "$INSTDIR\${UNINSTALL_FILENAME}" +2
    Goto xvInvalid
  IfFileExists "$INSTDIR\resources\app-update.yml" +2
    Goto xvInvalid
  IfFileExists "$INSTDIR\resources\xv-files.json" +2
    Goto xvInvalid
  !include "xv-checks.nsh"
  ClearErrors
  FileOpen $0 "$INSTDIR\.xv-activated" w
  IfErrors xvInvalid
  FileWrite $0 "${VERSION}"
  FileClose $0
  IfErrors xvInvalid
  !insertmacro xvWrite "verified"
  SetOutPath "$PLUGINSDIR"
  ; The working version remains available until this point. Only same-volume renames follow.
  StrCpy $xvReason "cannot move previous version"
  ClearErrors
  Rename "$xvTarget" "$xvBackup"
  IfErrors xvDiscard
  ClearErrors
  Rename "$INSTDIR" "$xvTarget"
  IfErrors xvRollback
  IfFileExists "$xvTarget\${APP_EXECUTABLE_FILENAME}" 0 xvIncomplete
  IfFileExists "$xvTarget\resources\app.asar" xvSwitched
  xvIncomplete:
  ClearErrors
  Rename "$xvTarget" "$INSTDIR"
  IfErrors xvRecovery
  xvRollback:
  ClearErrors
  Rename "$xvBackup" "$xvTarget"
  IfErrors xvRecovery
  StrCpy $xvReason "activation failed; previous version restored"
  Goto xvDiscard

  xvRecovery:
  StrCpy $xvReason "rollback blocked; previous version in .xv-previous-${VERSION}"
  Goto xvStop

  xvInvalid:
  StrCpy $xvReason "payload verification failed"
  xvDiscard:
  SetOutPath "$PLUGINSDIR"
  ; Only a staging directory created by this invocation can be discarded.
  StrCmp "$INSTDIR" "$xvTarget.xv-stage-${VERSION}" 0 xvStop
  RMDir /r "$INSTDIR"
  Goto xvStop

  xvSwitched:
  StrCpy $INSTDIR "$xvTarget"
  SetOutPath "$INSTDIR"
  !insertmacro xvWrite "activated; previous version retained until first render"
${EndIf}
Goto xvDone
xvStop:
!insertmacro xvWrite "deferred: $xvReason"
SetErrorLevel 2
Quit
xvDone:
ClearErrors
