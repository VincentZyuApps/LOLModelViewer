#ifndef ProductVersion
  #error ProductVersion is required
#endif
#ifndef PublishDirectory
  #error PublishDirectory is required
#endif
#ifndef ArtifactDirectory
  #error ArtifactDirectory is required
#endif

[Setup]
AppId={{A069F917-171D-4E68-A0EC-ACB6477084F4}
AppName=LOL Model Viewer
AppVersion={#ProductVersion}
DefaultDirName={localappdata}\Programs\LOLModelViewer
UsePreviousAppDir=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
OutputDir={#ArtifactDirectory}
OutputBaseFilename=LOLModelViewer-{#ProductVersion}-win-x64-setup
SetupIconFile={#PublishDirectory}\Webui\brand\helm.ico
UninstallDisplayIcon={app}\LOLModelViewer.Winui.exe
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
CloseApplications=yes
CloseApplicationsFilter=LOLModelViewer.Winui.exe,*.dll,*.pri
RestartApplications=no
DisableProgramGroupPage=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional icons:"

[Files]
Source: "{#PublishDirectory}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\LOL Model Viewer"; Filename: "{app}\LOLModelViewer.Winui.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\LOL Model Viewer"; Filename: "{app}\LOLModelViewer.Winui.exe"; WorkingDir: "{app}"; Tasks: desktopicon
