# Windows UI Automation checks on the real installer payload without CDP.
param([switch]$Lifecycle,[switch]$RequireSecondary)
$ErrorActionPreference='Stop'
if($RequireSecondary){
 if(!$Lifecycle -or $env:EDEN_TEST_MODEL){throw 'Isolated lifecycle without a model required'}
 Add-Type -AssemblyName System.Windows.Forms
 if([System.Windows.Forms.Screen]::AllScreens.Count -lt 2){throw 'No second display'}
}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase
$root=(Get-Item (Join-Path $PSScriptRoot '..')).FullName
$qa=Join-Path $root '.local\qa'
$exe=Join-Path $qa ("Citt"+[char]0xe0+" test\EDEN Carbon\app\EDEN Carbon.exe")
if ($Lifecycle) {
 $location=Get-ItemPropertyValue -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\EDEN Carbon Lifecycle QA' -Name InstallLocation
 $base=Join-Path $qa 'installer-cycle'
 $exe=(Get-Item -LiteralPath (Join-Path $location 'app\EDEN Carbon.exe')).FullName
 if (!$exe.StartsWith($base+'\Install ') -or !$exe.EndsWith('\EDEN Carbon Lifecycle QA\app\EDEN Carbon.exe')) {throw 'Expected isolated QA installation'}
 $payload=Get-Content -LiteralPath (Join-Path $base 'payload.json') -Raw | ConvertFrom-Json
 if ((Get-FileHash -LiteralPath $exe).Hash -ne $payload.'EDEN Carbon.exe'.sha256) {throw 'QA executable mismatch'}
}
$profile=[Guid]::NewGuid().ToString('N')
$browserData=Join-Path $qa ('wv-'+$profile)
$profileData=Join-Path $env:LOCALAPPDATA ('local.eden.carbon\Profili\'+$profile)
if ((Test-Path -LiteralPath $profileData) -or (Test-Path -LiteralPath $browserData)){throw 'Expected a new profile'}
Add-Content -LiteralPath (Join-Path $qa 'owned-profiles.txt') -Value $profile -Encoding ascii
$arguments="--profile-id $profile"
$previousData=$env:WEBVIEW2_USER_DATA_FOLDER
$previousFlags=$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
try {
 $env:WEBVIEW2_USER_DATA_FOLDER=$browserData
 if($RequireSecondary){
  $arguments+=' --require-secondary --no-gpu-monitor'
  $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--disable-gpu --disable-gpu-compositing --disable-background-networking --disable-component-update --no-first-run'
 }
 $process=Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -ArgumentList $arguments -PassThru -WindowStyle Hidden
} finally {
 $env:WEBVIEW2_USER_DATA_FOLDER=$previousData
 $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=$previousFlags
}
$jobId=$process.Id
function Find-CarbonElement {
 param([string]$Label)
 $query=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty,$Label)
 for ($n=0;$n -lt 200;$n++){
  $process.Refresh()
  if($process.HasExited){throw "Application closed: $($process.ExitCode)"}
  $handle=$process.MainWindowHandle
  # Ignore temporary native helper windows while WebView2 starts.
  if($handle -ne 0 -and $process.MainWindowTitle -eq 'EDEN Carbon'){
   $top=[Windows.Automation.AutomationElement]::FromHandle($handle)
   if($top.Current.ProcessId -ne $jobId){throw 'Unexpected owner of test window'}
   if($RequireSecondary) {
    $screen=[System.Windows.Forms.Screen]::FromHandle($handle)
    $rect=$top.Current.BoundingRectangle
    if($rect.IsEmpty -or $rect.Width -le 0 -or $rect.Height -le 0){Start-Sleep -Milliseconds 140;continue}
    if($screen.Primary){throw "Unexpected primary display for the verified window. Bounds $rect"}
    if ($Label -eq 'Italiano' -and !$script:checkedDisplay){
     $script:checkedDisplay=$true
     Write-Output "Checked secondary area $rect" | Out-Host
    }
   }
   $found=$top.FindFirst([Windows.Automation.TreeScope]::Descendants,$query)
   if ($found){return $found}
  }
  Start-Sleep -Milliseconds 140
 }
 throw "Expected accessible control: $Label"
}
function Invoke-CarbonElement {
 param([string]$Label)
 $entry=Find-CarbonElement $Label
 $action=$null
 if ($entry.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$action)) { $action.Invoke() }
 elseif ($entry.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern,[ref]$action)) { $action.Toggle() }
 else {throw "Unavailable activation pattern for $Label"}
}
try {
 Invoke-CarbonElement 'Italiano'
 Invoke-CarbonElement 'Continua'
 $null=Find-CarbonElement 'Importa GGUF'
 Write-Output 'Installed welcome accessible'
 if ($env:EDEN_TEST_MODEL) {
   Invoke-CarbonElement 'Importa GGUF'
   py -3.13 -B (Join-Path $PSScriptRoot 'native_dialog.py') $jobId pick $env:EDEN_TEST_MODEL
   if($LASTEXITCODE){throw 'File picker failed'}
   Invoke-CarbonElement 'Importa e usa'
   $box=Find-CarbonElement 'Messaggio'
   $box.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue('Scrivi una frase sul cielo.')
   Start-Sleep -Milliseconds 120
   Invoke-CarbonElement 'Invia'
   $null=Find-CarbonElement 'Salva nota'
   Write-Output 'Installed app returned a real answer'
   Invoke-CarbonElement 'Salva nota'
   Invoke-CarbonElement 'Salva'
   $null=Find-CarbonElement 'Nota salvata'
   Invoke-CarbonElement 'Apri nota'
   $null=Find-CarbonElement 'Biblioteca'
   Write-Output 'Installed app saved a note'
   Invoke-CarbonElement 'Home'
 } else {
   Invoke-CarbonElement 'Salta per ora'
 }
 $null=Find-CarbonElement 'Azioni rapide'
 Write-Output 'Installed Home accessible'
 if ($RequireSecondary) {
  if(!(Test-Path -LiteralPath (Join-Path $profileData 'Dati')) -or !(Test-Path -LiteralPath $browserData)){throw 'Profile isolation not confirmed'}
  Write-Output 'Isolated profile and secondary display confirmed'
 }
 if (!$Lifecycle) { & (Join-Path $root 'tools\smoke-setup.ps1') -Action Blocked }
} finally {
 if (!$process.HasExited) {py -3.13 -B (Join-Path $PSScriptRoot 'native_dialog.py') $jobId close}
 if (!$process.WaitForExit(15000)){throw 'Test window still open'}
}
