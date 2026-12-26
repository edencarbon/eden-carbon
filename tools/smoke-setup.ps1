param([ValidateSet("Install", "Repair", "Uninstall", "Blocked")][string]$Action="Install")
$ErrorActionPreference = 'Stop'
$Root=(Get-Item (Join-Path $PSScriptRoot '..')).FullName
$Version = (Get-Content -Raw (Join-Path $Root 'package.json') | ConvertFrom-Json).version
$Out = Join-Path $Root "release\test-$Version"
$Setup = Join-Path $Out "EDEN-Carbon-Setup-$Version-x64.exe"
$Target = Join-Path $Root (".local\qa\Citt"+[char]0xe0+" test\EDEN Carbon")
$Key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\EDEN Carbon'
$Shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'EDEN Carbon.lnk'
$Owned = Join-Path $Target 'eden-install.ini'
$App = Join-Path $Target 'app\EDEN Carbon.exe'
if (!$Target.StartsWith((Join-Path $Root '.local\qa\'))) { throw 'Target outside test directory' }
if ($Action -eq 'Install') {
  if ((Test-Path -LiteralPath $Key) -or (Test-Path -LiteralPath $Shortcut) -or (Test-Path -LiteralPath $Owned)) {throw 'Existing install, shortcut or data detected. Setup smoke test stopped.'}
} else {
  if (!(Test-Path -LiteralPath $Owned) -or (Get-ItemPropertyValue -Path $Key -Name InstallLocation) -ne $Target) { throw 'Unexpected installation, stopping' }
}
if ($Action -eq 'Uninstall') {
  $u=Start-Process -FilePath (Join-Path $Target 'Uninstall.exe') -ArgumentList "/S _?=$Target" -WindowStyle Hidden -Wait -PassThru
  if ($u.ExitCode -ne 0) {throw "Uninstall failed with $($u.ExitCode)"}
  if ((Test-Path -LiteralPath $Key) -or (Test-Path -LiteralPath $Shortcut) -or (Test-Path -LiteralPath $App)) {throw 'Uninstall incomplete'}
  Write-Output 'Uninstall OK. Start shortcut and app removed.'
} else {
  $p=Start-Process -FilePath $Setup -ArgumentList "/S /D=$Target" -WindowStyle Hidden -Wait -PassThru
  if($Action -eq 'Blocked'){
    if($p.ExitCode -ne 53){throw "Incorrect result for in-use repair: $($p.ExitCode)"}
    Write-Output 'Repair while running safely blocked'
    return
  }
  if($p.ExitCode -ne 0){throw "Setup failed with code $($p.ExitCode)"}
  if((Get-ItemPropertyValue -Path $Key -Name InstallLocation) -ne $Target){ throw 'Wrong uninstall location' }
  $link=(New-Object -ComObject WScript.Shell).CreateShortcut($Shortcut)
  if($link.TargetPath -ne $App){throw 'Wrong Start shortcut'}
  $files=(Get-Content -LiteralPath (Join-Path $Out 'payload.json') -Raw | ConvertFrom-Json).PSObject.Properties
  foreach($entry in $files){
    $installed=Join-Path (Join-Path $Target 'app') $entry.Name
    if((Get-FileHash -LiteralPath $installed).Hash -ne $entry.Value.sha256){ throw "Hash mismatch: $($entry.Name)" }
  }
  if (Get-ChildItem -LiteralPath $Target -Recurse -Filter '*.gguf') {throw 'Unexpected model file'}
  Write-Output "$Action OK. $(@($files).Count) files verified. Unicode path, per-user registration and shortcut OK. No weights."
}
