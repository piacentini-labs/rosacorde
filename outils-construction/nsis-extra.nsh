; Rosacorde : ne jamais installer PAR-DESSUS une version portable (la désinstallation effacerait ses données personnelles).
!macro customPageAfterChangeDir
  Page custom RosacordeVerifierDossier
  Function RosacordeVerifierDossier
    IfFileExists "$INSTDIR\portable.json" 0 rosacorde_ok
      MessageBox MB_OK|MB_ICONEXCLAMATION "Ce dossier contient une version portable de Rosacorde et ses données. Relancez l'installation et choisissez un autre dossier."
      Quit
    rosacorde_ok:
    Abort ; page sans contenu : on passe à la suivante
  FunctionEnd
!macroend
; Installation silencieuse (/S) : les pages ne s'affichent pas, la même vérification se fait au démarrage.
!macro customInit
  IfSilent 0 rosacorde_init_ok
  IfFileExists "$INSTDIR\portable.json" 0 rosacorde_init_ok
    SetErrorLevel 3
    Quit
  rosacorde_init_ok:
!macroend
