; Asks which mode to use, and writes it to the app's config file.
; A silent install uses read-only mode, or /MODE=developer.
; An existing config file is never changed, so updates keep the user's mode.

!define CONFIG_FOLDER "$APPDATA\${PRODUCT_NAME}"
!define CONFIG_FILE "${CONFIG_FOLDER}\config.json"

; The app is installed for one user, because each user has their own mode.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include LogicLib.nsh
  !include FileFunc.nsh

  Var Mode
  Var DeveloperButton

  !macro customInit
    StrCpy $Mode "readonly"
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "/MODE=" $R1
    ${IfNot} ${Errors}
    ${AndIf} $R1 == "developer"
      StrCpy $Mode "developer"
    ${EndIf}
  !macroend

  ; The functions are in the macro because the page tools aren't loaded before it is used.
  !macro customPageAfterChangeDir
    Page custom ModePage ModePageLeave

    Function ModePage
      ${If} ${FileExists} "${CONFIG_FILE}"
        Abort
      ${EndIf}

      !insertmacro MUI_HEADER_TEXT "Choose a mode" "How will you use ${PRODUCT_NAME}?"
      nsDialogs::Create 1018
      Pop $0
      ${If} $0 == error
        Abort
      ${EndIf}

      ${NSD_CreateRadioButton} 0 0 100% 12u "&Use automations"
      Pop $1
      ${NSD_CreateLabel} 12u 14u -12u 20u "See the tasks in production, run them, and check the results."
      Pop $0
      ${NSD_CreateRadioButton} 0 42u 100% 12u "&Develop automations"
      Pop $DeveloperButton
      ${NSD_CreateLabel} 12u 56u -12u 20u "Also create, change, and deploy tasks."
      Pop $0
      ${NSD_CreateLabel} 0 92u 100% 30u "You can change this later in the file config.json. The Workspaces screen in the app shows where it is."
      Pop $0

      ${If} $Mode == "developer"
        ${NSD_Check} $DeveloperButton
      ${Else}
        ${NSD_Check} $1
      ${EndIf}
      nsDialogs::Show
    FunctionEnd

    Function ModePageLeave
      ${NSD_GetState} $DeveloperButton $0
      ${If} $0 == ${BST_CHECKED}
        StrCpy $Mode "developer"
      ${Else}
        StrCpy $Mode "readonly"
      ${EndIf}
    FunctionEnd
  !macroend

  !macro customInstall
    ${IfNot} ${FileExists} "${CONFIG_FILE}"
      CreateDirectory "${CONFIG_FOLDER}"
      ClearErrors
      FileOpen $0 "${CONFIG_FILE}" w
      ${IfNot} ${Errors}
        FileWrite $0 '{$\r$\n  "mode": "$Mode"$\r$\n}$\r$\n'
        FileClose $0
      ${EndIf}
    ${EndIf}
  !macroend
!endif
