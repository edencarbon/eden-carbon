# Tests ONLY the installer built with --test-installation. Never use the production registration.
param([switch]$TestApp, [switch]$TestAllRecovery, [switch]$RequireSecondary)
$ErrorActionPreference = 'Stop'
if ($RequireSecondary) {
    if (!$TestApp -or $env:EDEN_TEST_MODEL) { throw 'Secondary-only check requires a fresh, model-free app run' }
    Add-Type -AssemblyName System.Windows.Forms
    if ([System.Windows.Forms.Screen]::AllScreens.Count -lt 2) { throw 'Secondary display unavailable' }
}
$root = (Get-Item (Join-Path $PSScriptRoot '..')).FullName
$base = (Get-Item (Join-Path $root '.local\qa\installer-cycle')).FullName
$name = 'EDEN Carbon Lifecycle QA'
$version = (Get-Content -Raw (Join-Path $root 'package.json') | ConvertFrom-Json).version
$setup = Join-Path $base "EDEN-Carbon-Setup-$version-x64.exe"
$key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$name"
$link = Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk"
$lightLink = Join-Path ([Environment]::GetFolderPath('Programs')) "$name (Light).lnk"
$regular = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\EDEN Carbon'
$original = Get-ItemPropertyValue -Path $regular -Name InstallLocation -ErrorAction SilentlyContinue
if ((Test-Path -LiteralPath $key) -or (Test-Path -LiteralPath $link) -or (Test-Path -LiteralPath $lightLink)) { throw 'Existing lifecycle test found. Check ownership before retrying.' }
if (Test-Path -LiteralPath Env:EDEN_QA_INSTALL_BREAK) { throw 'Pre-existing fault injection setting' }
$payload = (Get-Content -LiteralPath (Join-Path $base 'payload.json') -Raw | ConvertFrom-Json).PSObject.Properties
$id=[Guid]::NewGuid().ToString('N')
$test = Join-Path $base ("Install "+[char]0xE8+" "+$id)
$target = Join-Path $test $name
$exe = Join-Path $target 'app\EDEN Carbon.exe'
$marker = Join-Path $target 'eden-install.ini'
$doc = Join-Path $test 'Dati\sample.md'
$foreign = Join-Path $test 'Keep me'
New-Item -ItemType Directory -Path (Split-Path -Parent $doc),$foreign | Out-Null
Set-Content -LiteralPath $doc -Value $id -Encoding ascii
Set-Content -LiteralPath (Join-Path $foreign 'sample.txt') -Value $id -Encoding ascii

function Assert-SyntheticPath([string]$Path) {
    $full = [IO.Path]::GetFullPath($Path)
    if ($full -cne $Path -or !$full.StartsWith($test+'\',[StringComparison]::OrdinalIgnoreCase) -or
        !$test.StartsWith($base+'\',[StringComparison]::OrdinalIgnoreCase) -or !$test.EndsWith($id)) {
        throw 'Not the isolated fixture path'
    }
    $current = $base
    foreach ($segment in $full.Substring($base.Length + 1).Split('\')) {
        $current = Join-Path $current $segment
        $item = Get-Item -LiteralPath $current -Force
        if ($item.FullName -ne $current -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Unexpected link or path in QA installation'
        }
    }
}

function Invoke-VerifiedSetup([string]$Path,[string]$Arguments,[int]$Expected) {
    if ($Path -eq $setup) {
        if ((Get-FileHash -LiteralPath $Path).Hash -ne $installerHash) {throw 'QA installer changed'}
    } elseif ($Path -eq (Join-Path $target 'Uninstall.exe')) {
        Assert-SyntheticPath $Path
        if ((Get-FileHash -LiteralPath $Path).Hash -ne $removalHash) {throw 'QA uninstaller changed'}
    } else {throw 'Unexpected program in setup test'}
    $p=Start-Process -FilePath $Path -ArgumentList $Arguments -WindowStyle Hidden -Wait -PassThru
    if ($p.ExitCode -ne $Expected) {throw "Setup returned $($p.ExitCode), expected $Expected"}
}

function Test-PayloadTree([string]$Tree) {
    $directory = Join-Path $target $Tree
    Assert-SyntheticPath $directory
    foreach ($entry in $payload) {
        $path = Join-Path $directory $entry.Name
        Assert-SyntheticPath $path
        if ((Get-FileHash -LiteralPath $path).Hash -ne $entry.Value.sha256) {throw "Mismatch $Tree\$($entry.Name)"}
    }
}

function Test-CheckedPayload {
    if ((Get-ItemPropertyValue -LiteralPath $key -Name InstallLocation) -ne $target -or !(Test-Path -LiteralPath $marker)) { throw 'Incorrect QA registration' }
    $shell = New-Object -ComObject WScript.Shell
    $normal = $shell.CreateShortcut($link)
    if ($normal.TargetPath -ne $exe -or $normal.Arguments) { throw 'Incorrect QA shortcut' }
    $light = $shell.CreateShortcut($lightLink)
    if ($light.TargetPath -ne $exe -or $light.Arguments -cne '--light') { throw 'Incorrect light launch shortcut' }
    $stamp = Get-ItemPropertyValue -LiteralPath $key -Name LightShortcutTime
    if ($stamp -notmatch '^-?\d+--?\d+$') { throw 'Missing light shortcut registration' }
    Test-PayloadTree 'app'
    foreach ($sub in 'app.new','app.old') {
        if (Test-Path -LiteralPath (Join-Path $target $sub)) {throw "Unexpected staged folder $sub"}
    }
}

function Test-InterruptedRepair([ValidateSet('staged','moved','switched','registered')][string]$Phase) {
    Test-CheckedPayload
    $pending = Join-Path $target 'app.pending'
    $savedName = "qa-pending-$Phase"
    $saved = Join-Path $target $savedName
    if ((Test-Path -LiteralPath $pending) -or (Test-Path -LiteralPath $saved)) {throw 'Unexpected pending QA fixture'}
    try {
        $env:EDEN_QA_INSTALL_BREAK = $Phase
        Invoke-VerifiedSetup $setup "/S /D=$target" 58
    } finally {
        [Environment]::SetEnvironmentVariable('EDEN_QA_INSTALL_BREAK',$null,'Process')
    }
    if ($Phase -eq 'moved') {
        if (Test-Path -LiteralPath (Join-Path $target 'app')) {throw 'The first move did not happen'}
        Test-PayloadTree 'app.old'
        Test-PayloadTree 'app.new'

        # A foreign file in staging or another occupant of the backup slot
        # must block promotion and remain unchanged. Preserve both fixtures.
        $extra = Join-Path $target 'app.new\qa-proof.txt'
        $other = Join-Path $target 'qa-proof.txt'
        if ((Test-Path -LiteralPath $extra) -or (Test-Path -LiteralPath $other)) {throw 'QA names in use'}
        New-Item -ItemType File -Path $extra -Value $id | Out-Null
        Invoke-VerifiedSetup $setup "/S /D=$target" 57
        Assert-SyntheticPath $extra
        Assert-SyntheticPath $target
        if ((Get-Content -LiteralPath $extra -Raw) -ne $id -or (Test-Path -LiteralPath $other)) {throw 'Unexpected change to foreign file'}
        Move-Item -LiteralPath $extra -Destination $other
        New-Item -ItemType Directory -Path $pending | Out-Null
        $proof = Join-Path $pending 'keep.txt'
        New-Item -ItemType File -Path $proof -Value $id | Out-Null
        Invoke-VerifiedSetup $setup "/S /D=$target" 57
        Assert-SyntheticPath $proof
        if ((Get-Content -LiteralPath $proof -Raw) -ne $id -or (Test-Path -LiteralPath (Join-Path $target 'qa-held'))) {throw 'Backup slot changed'}
        Rename-Item -LiteralPath $pending -NewName 'qa-held'
        if (Test-Path -LiteralPath (Join-Path $target 'app')) {throw 'Partial recovery on a conflict'}
        Test-PayloadTree 'app.old'
        Test-PayloadTree 'app.new'
    } else {
        Test-PayloadTree 'app'
        if ($Phase -eq 'staged') { Test-PayloadTree 'app.new' }
        else { Test-PayloadTree 'app.old' }
    }
    # NSIS normally delegates removal to a temporary copy. For a refusal
    # only, keep the checked QA uninstaller in place to observe its exit code.
    Invoke-VerifiedSetup (Join-Path $target 'Uninstall.exe') "/S _?=$target" 57
    Invoke-VerifiedSetup $setup "/S /D=$target" 59
    Test-CheckedPayload
    Test-PayloadTree 'app.pending'
    Assert-SyntheticPath $pending
    if (Test-Path -LiteralPath $saved) {throw 'Refusing to overwrite an unrelated fixture'}
    Rename-Item -LiteralPath $pending -NewName $savedName
    Write-Output "Recovery after $Phase preserved both checked copies"
}
function Invoke-VerifiedUninstall {
    Test-CheckedPayload
    $resolved=(Get-Item -LiteralPath $target).FullName
    if ($resolved -ne $target -or !$resolved.StartsWith($base+'\') -or !$resolved.EndsWith('\'+$name)) {throw 'Outside QA path'}
    Invoke-VerifiedSetup (Join-Path $target 'Uninstall.exe') '/S' 0
    if (Test-Path -LiteralPath $lightLink) {throw 'QA light shortcut was not removed'}
    if ((Test-Path -LiteralPath $key) -or (Test-Path -LiteralPath $link) -or (Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $marker)) {throw 'QA uninstall incomplete'}
    if ((Get-Content -LiteralPath $doc) -ne $id) {throw 'Lost synthetic user data'}
}
$stamp = Join-Path $base 'test-setup.sha256'
if (!(Test-Path -LiteralPath $stamp) -or (Get-Content -LiteralPath $stamp) -ne (Get-FileHash -LiteralPath $setup).Hash) {throw 'Unexpected QA installer. Build tools/package.py --test-installation first.'}
$installerHash = (Get-Content -LiteralPath $stamp -Raw).Trim()
Invoke-VerifiedSetup $setup "/S /D=$foreign" 53
if ((Get-Content -LiteralPath (Join-Path $foreign 'sample.txt')) -ne $id) { throw 'Nonempty directory changed' }
Write-Output 'Refused unrelated directory'
Invoke-VerifiedSetup $setup "/S /D=$target" 0
Test-CheckedPayload
$removal = Join-Path $target 'Uninstall.exe'
Assert-SyntheticPath $removal
$removalHash = (Get-FileHash -LiteralPath $removal).Hash
Write-Output "Installation with Unicode path verified. $(@($payload).Count) files"
$locked=[IO.File]::Open($exe,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
try { Invoke-VerifiedSetup $setup "/S /D=$target" 53 }
finally { $locked.Dispose() }
Test-CheckedPayload
Write-Output 'In-use repair refused with original payload intact'
Test-InterruptedRepair 'moved'
Test-InterruptedRepair 'switched'
if ($TestAllRecovery) {
    Test-InterruptedRepair 'staged'
    Test-InterruptedRepair 'registered'
}
Invoke-VerifiedSetup $setup "/S /D=$target" 0
Test-CheckedPayload
if ($TestApp) {
    try { & "$PSScriptRoot\installed.ps1" -Lifecycle -RequireSecondary:$RequireSecondary }
    catch {
        $cause=$_
        if (!(Get-Process -Name 'EDEN Carbon' -ErrorAction SilentlyContinue | Where-Object Path -eq $exe)) { Invoke-VerifiedUninstall }
        throw $cause
    }
    Test-CheckedPayload
    Write-Output 'Installed app verified in a separate profile'
}
Set-Content -LiteralPath (Join-Path $target 'app\README.it.md') -Value 'QA only. Restore on repair.'
Set-Content -LiteralPath (Join-Path $target 'keep.txt') -Value $id -Encoding ascii
foreach($i in 1..3) {
    Invoke-VerifiedSetup $setup "/S /D=$target" 0
    Test-CheckedPayload
    Write-Output "Repair $i verified"
}
$older = Join-Path $target 'app.previous-0\README.it.md'
Assert-SyntheticPath $older
if ((Get-Content -LiteralPath $older) -ne 'QA only. Restore on repair.') {throw 'Lost changed prior file'}
Invoke-VerifiedUninstall
foreach ($proof in 'qa-held\keep.txt','qa-proof.txt') {
    $proofPath = Join-Path $target $proof
    Assert-SyntheticPath $proofPath
    if ((Get-Content -LiteralPath $proofPath -Raw) -ne $id) {throw 'Lost recovery fixture'}
}
Assert-SyntheticPath $older
Test-PayloadTree 'qa-pending-moved'
Test-PayloadTree 'qa-pending-switched'
if ((Get-Content -LiteralPath (Join-Path $target 'keep.txt')) -ne $id) {throw 'Non-EDEN file removed'}
Write-Output 'Uninstall kept synthetic data and unrelated file'
$target = Join-Path (Join-Path $test 'Again') $name
$exe = Join-Path $target 'app\EDEN Carbon.exe'
$marker = Join-Path $target 'eden-install.ini'
Invoke-VerifiedSetup $setup "/S /D=$target" 0
Test-CheckedPayload
# Keep an exact copy of only the validated QA payload. Never copy a tree
# recursively, use the regular installation or launch anything in the copy.
$savedTree = 'app.previous-0'
$savedRoot = Join-Path $target $savedTree
Assert-SyntheticPath $target
New-Item -ItemType Directory -Path $savedRoot | Out-Null
foreach ($entry in $payload) {
    $src = Join-Path (Join-Path $target 'app') $entry.Name
    Assert-SyntheticPath $src
    $dst = Join-Path $savedRoot $entry.Name
    $folder = Split-Path -Parent $dst
    [IO.Directory]::CreateDirectory($folder) | Out-Null
    Assert-SyntheticPath $folder
    [IO.File]::Copy($src, $dst, $false)
}
Test-PayloadTree $savedTree
Invoke-VerifiedUninstall
Test-PayloadTree $savedTree
Invoke-VerifiedSetup $setup "/S /D=$target" 0
Test-PayloadTree $savedTree
Invoke-VerifiedUninstall
Test-PayloadTree $savedTree
# A single unknown file removes eligibility for same-directory reuse.
# Silent setup must refuse with 53, never take the interactive alternative.
$extra = Join-Path $savedRoot 'qa-proof.txt'
New-Item -ItemType File -Path $extra -Value $id | Out-Null
Invoke-VerifiedSetup $setup "/S /D=$target" 53
Test-PayloadTree $savedTree
Assert-SyntheticPath $extra
if ((Get-Content -LiteralPath $extra -Raw) -ne $id -or
    (Test-Path -LiteralPath "$target (2)") -or (Test-Path -LiteralPath $key) -or
    (Test-Path -LiteralPath $marker) -or (Test-Path -LiteralPath (Join-Path $target 'app'))) {
    throw 'Silent setup altered an unverified backup or selected a different directory'
}
if ((Get-ItemPropertyValue -LiteralPath $regular -Name InstallLocation -ErrorAction SilentlyContinue) -ne $original) {throw 'Regular installation path changed'}
Write-Output 'Same-path reinstall preserved the checked backup. Silent fallback refused. Regular registration unchanged.'
