; Runs after the installer has selected the final location and obtained its UAC context.
!include "xv-size.nsh"
Var /GLOBAL xvUpdate
Var /GLOBAL xvTarget
Var /GLOBAL xvBackup
Var /GLOBAL xvLog
Var /GLOBAL xvReason

!macro xvWrite message
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  ${GetTime} "" "L" $0 $1 $2 $3 $4 $5 $6
  ClearErrors
  FileOpen $7 "$xvLog" a
  ${IfNot} ${Errors}
    FileSeek $7 0 END
    FileWrite $7 "$2-$1-$0 $4:$5:$6 v${VERSION} ${message}$\r$\n"
    FileClose $7
  ${EndIf}
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
  ClearErrors
!macroend

!macro xvSpace folder required
  System::Call 'kernel32::GetDiskFreeSpaceExW(w "${folder}", *l .r0, p 0, p 0) i.r1'
  StrCpy $xvReason "cannot read free space"
  StrCmp $1 0 xvStop
  StrCpy $xvReason "insufficient disk space (free=$0, required=${required})"
  ${If} $0 L< ${required}
    Goto xvStop
  ${EndIf}
!macroend

StrCpy $xvUpdate 0
StrCpy $xvTarget "$INSTDIR"
StrCpy $xvBackup "$INSTDIR.xv-previous-${VERSION}"
SetShellVarContext current
CreateDirectory "$APPDATA\hockey-video-analysis-itaa"
StrCpy $xvLog "$APPDATA\hockey-video-analysis-itaa\install-log.txt"
${If} $installMode == "all"
  SetShellVarContext all
${EndIf}
!insertmacro xvWrite "begin"
ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
${If} $0 == "$INSTDIR"
${AndIf} ${FileExists} "$appExe"
${AndIf} ${FileExists} "$INSTDIR\resources\app.asar"
${AndIf} ${FileExists} "$INSTDIR\${UNINSTALL_FILENAME}"
  StrCpy $xvUpdate 1
${ElseIf} ${isUpdated}
  StrCpy $xvReason "unrecognized installation; repair manually"
  Goto xvStop
${EndIf}

${If} $xvUpdate == 1
  !insertmacro xvWrite "preflight"
  ; Only handle a dedicated, local application directory. Never replace a volume or junction.
  ${GetParent} "$xvTarget" $3
  StrCpy $xvReason "unsafe update directory"
  StrCmp $3 "" xvStop
  StrCpy $0 "$xvTarget" 2
  StrCmp $0 "\\" xvStop
  System::Call 'kernel32::GetFileAttributesW(w "$xvTarget") i.r0'
  IntOp $1 $0 & 0x400
  StrCmp $1 0 +2
    Goto xvStop
  StrLen $0 "$xvTarget"
  IntCmp $0 195 xvStop 0 xvStop
  StrCpy $xvReason "previous recovery directory exists"
  IfFileExists "$xvBackup\*.*" xvStop
  ; No taskkill. A cancelled close, another instance or a busy recording must win.
  ${If} ${isUpdated}
    StrCpy $2 20
    xvWait:
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
    StrCmp $R0 603 xvIdle
    Sleep 500
    IntOp $2 $2 - 1
    StrCpy $xvReason "application still running"
    IntCmp $2 0 xvStop xvStop xvWait
    xvIdle:
  ${EndIf}
  ${GetRoot} "$PLUGINSDIR" $4
  ${GetRoot} "$xvTarget" $5
  ${If} $4 == $5
    !insertmacro xvSpace "$xvTarget" ${XV_COMBINED_BYTES}
  ${Else}
    !insertmacro xvSpace "$PLUGINSDIR" ${XV_TEMP_BYTES}
    !insertmacro xvSpace "$xvTarget" ${XV_TARGET_BYTES}
  ${EndIf}
  ; Create a new, empty sibling. A leftover directory is never overwritten.
  StrCpy $INSTDIR "$xvTarget.xv-stage-${VERSION}"
  StrCpy $xvReason "cannot create staging directory"
  System::Call 'kernel32::CreateDirectoryW(w "$INSTDIR", p 0) i.r0'
  StrCmp $0 0 xvStop
  !insertmacro xvWrite "extracting into stage"
${EndIf}
