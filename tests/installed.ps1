# Windows UI Automation checks on the real installer payload without CDP.
param([switch]$Lifecycle,[switch]$RequireSecondary,[switch]$WindowModes,[switch]$ObserveOnly)
$ErrorActionPreference='Stop'
if($ObserveOnly -and !($WindowModes -and $RequireSecondary)){throw 'Passive observation requires the isolated secondary window test'}
if($WindowModes){
 if($Lifecycle -or $env:EDEN_TEST_MODEL){throw 'Use a fresh window fixture without a model'}
 Add-Type -AssemblyName System.Windows.Forms
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class EdenWindowProbe {
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
 [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hwnd);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hwnd);
 [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left,Top,Right,Bottom; }
 [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out Rect rect, int size);
 public static int[] VisibleEdges(IntPtr hwnd) {
   // DWMWA_EXTENDED_FRAME_BOUNDS is in physical pixels and excludes invisible resize borders.
   Rect frame;
   if (DwmGetWindowAttribute(hwnd,9,out frame,Marshal.SizeOf(typeof(Rect)))!=0 ||
       frame.Left>=frame.Right || frame.Top>=frame.Bottom) return null;
   return new int[] { frame.Left,frame.Top,frame.Right,frame.Bottom };
 }
}
'@
}
if($RequireSecondary){
 if((!$Lifecycle -and !$WindowModes) -or $env:EDEN_TEST_MODEL){throw 'Isolated lifecycle without a model required'}
 Add-Type -AssemblyName System.Windows.Forms
 if([System.Windows.Forms.Screen]::AllScreens.Count -lt 2){throw 'No second display'}
}
if($ObserveOnly){
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public sealed class EdenPassiveFrame {
 const int ExtendedFrameBounds=9, Cloaked=14, PrimaryMonitor=1;
 [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left,Top,Right,Bottom; }
 [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public Rect Screen,Work; public int Flags; }
 [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
 [DllImport("user32.dll")] static extern IntPtr MonitorFromRect(ref Rect rect, uint flags);
 [DllImport("user32.dll",ExactSpelling=true)] static extern bool GetMonitorInfoW(IntPtr monitor, ref MonitorInfo data);
 [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out Rect rect, int size);
 [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);
 IntPtr window, monitor;
 public string Bounds { get; private set; }
 public static bool Owned(IntPtr hwnd, int pid) {
   uint owner;
   return hwnd!=IntPtr.Zero && GetWindowThreadProcessId(hwnd,out owner)!=0 && owner==(uint)pid;
 }
 public void Check(IntPtr hwnd, int pid) {
   if (!Owned(hwnd,pid) || (window!=IntPtr.Zero && window!=hwnd))
     throw new InvalidOperationException("The preview window changed");
   // DWM reports visible frame bounds in physical pixels, excluding invisible
   // resize borders. Read fresh monitor bounds in the same coordinate system.
   IntPtr previous=SetThreadDpiAwarenessContext(new IntPtr(-4)); // per-monitor v2
   if (previous==IntPtr.Zero) previous=SetThreadDpiAwarenessContext(new IntPtr(-3));
   if (previous==IntPtr.Zero) throw new InvalidOperationException("Missing per-monitor DPI support");
   try {
     Rect frame;
     int cloaked;
     if (DwmGetWindowAttribute(hwnd,Cloaked,out cloaked,sizeof(int))!=0 || cloaked!=0 ||
         DwmGetWindowAttribute(hwnd,ExtendedFrameBounds,out frame,Marshal.SizeOf(typeof(Rect)))!=0 ||
         frame.Left>=frame.Right || frame.Top>=frame.Bottom)
       throw new InvalidOperationException("No visible preview frame");
     var current=MonitorFromRect(ref frame,0);
     var info=new MonitorInfo { Size=Marshal.SizeOf(typeof(MonitorInfo)) };
     if (current==IntPtr.Zero || (monitor!=IntPtr.Zero && current!=monitor) ||
         !GetMonitorInfoW(current,ref info) || (info.Flags & PrimaryMonitor)!=0 ||
         frame.Left<info.Work.Left || frame.Top<info.Work.Top ||
         frame.Right>info.Work.Right || frame.Bottom>info.Work.Bottom)
       throw new InvalidOperationException("Preview left the selected secondary work area");
     window=hwnd;
     monitor=current;
     Bounds=String.Format("{0},{1},{2},{3}",frame.Left,frame.Top,frame.Right,frame.Bottom);
   } finally {
     if (SetThreadDpiAwarenessContext(previous)==IntPtr.Zero)
       throw new InvalidOperationException("Could not restore the probe thread DPI context");
   }
 }
}
'@
 $observation=[EdenPassiveFrame]::new()
 $observed=$false
}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase
$root=(Get-Item (Join-Path $PSScriptRoot '..')).FullName
$qa=Join-Path $root '.local\qa'
$exe=Join-Path $qa ("Citt"+[char]0xe0+" test\EDEN Carbon\app\EDEN Carbon.exe")
if($WindowModes){
 $exe=(Get-Item -LiteralPath (Join-Path $root '.local\target\release\eden-carbon.exe')).FullName
 if(!$exe.StartsWith($root+'\.local\target\release\') -or !$env:EDEN_TEST_WINDOW_SHA256 -or
    (Get-FileHash -LiteralPath $exe).Hash -ne $env:EDEN_TEST_WINDOW_SHA256){throw 'Unverified test executable'}
}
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
$arguments="--new-isolated-profile $profile"
$previousData=$env:WEBVIEW2_USER_DATA_FOLDER
$previousFlags=$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
try {
 $env:WEBVIEW2_USER_DATA_FOLDER=$browserData
 if($RequireSecondary -or $WindowModes){
  if($RequireSecondary){$arguments+=' --require-secondary'}
  $arguments+=' --no-gpu-monitor'
  $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--disable-gpu --disable-gpu-compositing --disable-background-networking --disable-component-update --no-first-run'
 }
 if ($ObserveOnly) {
  $priorForeground=[EdenWindowProbe]::GetForegroundWindow()
  if($priorForeground -eq [IntPtr]::Zero){throw 'INCONCLUSIVE no stable foreground before launch'}
 }
 $process=Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -ArgumentList $arguments -PassThru -WindowStyle Hidden
} finally {
 $env:WEBVIEW2_USER_DATA_FOLDER=$previousData
 $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=$previousFlags
}
$jobId=$process.Id
function Confirm-PassivePreview {
 param([IntPtr]$Preview,[switch]$Waiting)
 $foreground=[EdenWindowProbe]::GetForegroundWindow()
 if($Preview -ne [IntPtr]::Zero -and $foreground -eq $Preview){throw 'Preview became foreground'}
 if($foreground -ne $priorForeground){throw 'INCONCLUSIVE foreground changed during observation'}
 if($Waiting){return}
 if($process.HasExited -or ![EdenWindowProbe]::IsWindowVisible($Preview) -or [EdenWindowProbe]::IsIconic($Preview)){
  throw 'Expected a visible secondary preview'
 }
 $observation.Check($Preview,$jobId)
}
function Find-CarbonElement {
 param([string]$Label,[switch]$Actionable)
 $query=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty,$Label)
 for ($n=0;$n -lt $(if($WindowModes){65}else{200});$n++){
  $process.Refresh()
  if($process.HasExited){throw "Application closed: $($process.ExitCode)"}
  $handle=$process.MainWindowHandle
  # Ignore temporary native helper windows while WebView2 starts.
  $ready=$handle -ne 0 -and $process.MainWindowTitle -eq 'EDEN Carbon'
  if($ObserveOnly){Confirm-PassivePreview $handle -Waiting:(!$ready)}
  if($ready){
   $top=[Windows.Automation.AutomationElement]::FromHandle($handle)
   if($top.Current.ProcessId -ne $jobId){throw 'Unexpected owner of test window'}
   if($RequireSecondary -and !$ObserveOnly) {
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
   if ($found -and (!$Actionable -or ($found.Current.IsEnabled -and !$found.Current.IsOffscreen))){return $found}
  }
  Start-Sleep -Milliseconds 140
 }
 throw "Expected accessible control: $Label"
}
function Invoke-CarbonElement {
 param([string]$Label)
 $entry=Find-CarbonElement $Label -Actionable
 $action=$null
 if ($entry.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$action)) { $action.Invoke() }
 elseif ($entry.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern,[ref]$action)) { $action.Toggle() }
 elseif ($WindowModes -and $entry.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$action)) { $action.Expand() }
 else {throw "Unavailable activation pattern for $Label"}
}
function Select-CarbonLanguage {
 # Wait for the complete English dialog before activating the pressed button.
 # WebView2 can expose the first accessible subtree during initial placement.
 $null=Find-CarbonElement 'Continue' -Actionable
 $null=Find-CarbonElement 'Italiano' -Actionable
 Start-Sleep -Milliseconds 300
 $entry=Find-CarbonElement 'Italiano' -Actionable
 $toggle=$null
 if ($entry.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern,[ref]$toggle)){
  if ($toggle.Current.ToggleState -ne [Windows.Automation.ToggleState]::Off){throw 'Expected English on first launch'}
  $toggle.Toggle()
 } else {
  Invoke-CarbonElement 'Italiano'
 }
 # Verify the result of a single activation. Never advance on an English fallback.
 $null=Find-CarbonElement 'Continua' -Actionable
}
try {
 if ($ObserveOnly) {
  # Never invoke, click, capture or change focus. Use only our own QA window.
  $null=Find-CarbonElement 'Continue' -Actionable
  $null=Find-CarbonElement 'Italiano' -Actionable
  $handle=$process.MainWindowHandle
  Confirm-PassivePreview $handle
  foreach($tick in 1..60) {
   Start-Sleep -Milliseconds 50
   Confirm-PassivePreview $handle
  }
  if(!(Test-Path -LiteralPath (Join-Path $profileData 'Dati')) -or !(Test-Path -LiteralPath $browserData)){throw 'Profile isolation not confirmed'}
  Confirm-PassivePreview $handle
  $observed=$true
  return
 }
 Select-CarbonLanguage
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
 if($WindowModes){
  $process.Refresh()
  $script:targetWindow=$process.MainWindowHandle
  $script:initialFrame=$null
  function Confirm-RestoredFrame([IntPtr]$Handle){
   # Allow three logical pixels per edge for DPI rounding. Always compare
   # against the first stable Home frame so repeated cycles cannot drift.
   $dpi=[EdenWindowProbe]::GetDpiForWindow($Handle)
   if(!$dpi){throw 'Missing window DPI'}
   $tolerance=[Math]::Ceiling(3.0*$dpi/96.0)
   $previous=$null
   for($tick=0;$tick -lt 16;$tick++){
    if($tick){Start-Sleep -Milliseconds 70}
    $edges=[EdenWindowProbe]::VisibleEdges($Handle)
    if($null -eq $edges){$previous=$null;continue}
    if(($edges -join ',') -eq ($previous -join ',')){
     if($null -eq $script:initialFrame){$script:initialFrame=$edges}
     $matchesFrame=$true
     foreach($i in 0..3){
      if([Math]::Abs($edges[$i]-$script:initialFrame[$i]) -gt $tolerance){$matchesFrame=$false}
     }
     if($matchesFrame){return}
    }
    $previous=$edges
   }
   throw "Unstable or shifted restored frame. Initial [$script:initialFrame], last [$edges], tolerance $tolerance px at $dpi DPI"
  }
  function Confirm-WindowMode([string]$Expected){
   Start-Sleep -Milliseconds 420
   $h=$script:targetWindow
   $screen=[System.Windows.Forms.Screen]::FromHandle($h)
   $native=[Windows.Automation.AutomationElement]::FromHandle($h)
   if($native.Current.ProcessId -ne $jobId -or $screen.Primary -eq $RequireSecondary.IsPresent -or
    ![EdenWindowProbe]::IsWindowVisible($h) -or [EdenWindowProbe]::IsIconic($h)){throw "Lost EDEN window during $Expected"}
   $box=$native.Current.BoundingRectangle
   $max=[EdenWindowProbe]::IsZoomed($h)
   if($box.IsEmpty -or $box.Width -lt 360 -or $box.Height -lt 380){throw 'Empty window bounds'}
   if($Expected -eq 'maximized' -and !$max){throw 'Square did not maximize'}
   if($Expected -eq 'restored'){
    if($max){throw 'Window still maximized after restore'}
    Confirm-RestoredFrame $h
   }
   if($Expected -eq 'fullscreen' -and ($box.Width -lt $screen.Bounds.Width -or $box.Height -lt $screen.Bounds.Height)){throw "Full screen did not fill monitor $box"}
   Write-Output "PASS $Expected visible on primary=$($screen.Primary) at $box"
  }
  Confirm-WindowMode 'restored'
  foreach($cycle in 1,2){
   Invoke-CarbonElement 'Ingrandisci finestra'
   $null=Find-CarbonElement 'Ripristina finestra' -Actionable
   Confirm-WindowMode 'maximized'
   Invoke-CarbonElement 'Ripristina finestra'
   $null=Find-CarbonElement 'Ingrandisci finestra' -Actionable
   Confirm-WindowMode 'restored'
  }
  foreach($label in 'Schermo intero F11','Esci da schermo intero F11'){
   Invoke-CarbonElement 'Vista e zoom'
   Invoke-CarbonElement $label
   if($label -eq 'Schermo intero F11'){
    Confirm-WindowMode 'fullscreen'
   }else{
    # The closed menu cannot supply this label. The title bar must reappear.
    $null=Find-CarbonElement 'Ingrandisci finestra' -Actionable
    Confirm-WindowMode 'restored'
   }
  }
 } elseif (!$Lifecycle) { & (Join-Path $root 'tools\smoke-setup.ps1') -Action Blocked }
} finally {
 if ($ObserveOnly) {
  # A foreground change can end observation before the main window exists.
  # Wait for our own preview and request a normal close without activating it.
  for($n=0;$n -lt 65 -and !$process.HasExited;$n++){
   $process.Refresh()
   $handle=$process.MainWindowHandle
   if([EdenPassiveFrame]::Owned($handle,$jobId) -and $process.MainWindowTitle -eq 'EDEN Carbon' -and $process.CloseMainWindow()){break}
   Start-Sleep -Milliseconds 140
  }
 } elseif (!$process.HasExited) {py -3.13 -B (Join-Path $PSScriptRoot 'native_dialog.py') $jobId close}
 if (!$process.WaitForExit(15000)){throw 'Test window still open'}
 if ($ObserveOnly -and $observed) {
  if([EdenWindowProbe]::GetForegroundWindow() -ne $priorForeground){throw 'INCONCLUSIVE foreground changed during cleanup'}
  Write-Output "PASS passive secondary preview. Bounds $($observation.Bounds). Foreground unchanged=True at each sample. No UI action."
 }
}
