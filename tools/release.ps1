# Local unsigned preview only. Nothing here publishes to a server or installs EDEN.
param([switch]$TestLifecycle)
$ErrorActionPreference = 'Stop'
# npm may inherit incompatible PowerShell Core module paths into Windows PowerShell.
$originalModulePath = $env:PSModulePath
$env:PSModulePath = "$PSHOME\Modules;$originalModulePath"
. "$PSScriptRoot\env.ps1"
Push-Location -LiteralPath $root
try {
    if ($env:TAURI_CONFIG -or $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS) {throw 'Build without browser diagnostic overrides'}
    foreach ($path in '.local\rust\bin\rustc.exe','.local\w64devkit\bin\gcc.exe','node_modules\vite\package.json') {
        if (!(Test-Path -LiteralPath $path)) {throw "Missing $path. See docs/BUILD.md"}
    }
    function Invoke-CheckedProgram([string]$Label, [string]$Command, [string[]]$Arguments) {
        Write-Host "== $Label =="
        & $Command @Arguments
        if ($LASTEXITCODE -ne 0) {throw "$Label returned $LASTEXITCODE"}
        $script:steps += $Label
    }
    $script:steps = @()
    $ver = (Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json).version
    $dest = Join-Path $root "release\test-$ver"
    $commit = 'source archive'
    $status = 'unverified'
    if ((Test-Path -LiteralPath '.git') -and (Get-Command git.exe -ErrorAction SilentlyContinue)) {
        $commit = git.exe rev-parse --verify HEAD
        if ($LASTEXITCODE) {throw 'Cannot determine revision'}
        $status = if (git.exe status --porcelain) { 'local changes' } else { 'clean' }
    }
    Invoke-CheckedProgram 'Engine file verification' 'py.exe' @('-3.13','-B','tools/engine.py')
    Invoke-CheckedProgram 'TypeScript and production UI' 'npm.cmd' @('run','build')
    Invoke-CheckedProgram 'Offline UI fixtures' 'node.exe' @('tests/offline.mjs')
    Invoke-CheckedProgram 'Package file and documentation checks' 'py.exe' @('-3.13','-B','tests/release_files.py')
    Invoke-CheckedProgram 'Rust checks' 'cargo.exe' @('test','--manifest-path','src-tauri/Cargo.toml','--release','--locked','--','--test-threads=1')
    Invoke-CheckedProgram 'Rust production build' 'cargo.exe' @('build','--manifest-path','src-tauri/Cargo.toml','--release','--locked')
    if ($TestLifecycle) {
        Invoke-CheckedProgram 'Isolated installer' 'py.exe' @('-3.13','-B','tools/package.py','--test-installation')
        & "$PSScriptRoot\..\tests\setup-cycle.ps1"
        if (!$?) {throw 'Lifecycle test failed'}
        $script:steps += 'Isolated install, repairs, uninstall and reinstall'
    }
    Invoke-CheckedProgram 'NSIS, notices and manifest' 'py.exe' @('-3.13','-B','tools/package.py')
    $originalNotices = $env:EDEN_TEST_NOTICES
    try {
        $env:EDEN_TEST_NOTICES = $dest
        Invoke-CheckedProgram 'Bundled license inventory' 'cargo.exe' @('test','--manifest-path','src-tauri/Cargo.toml','--release','--locked','--bin','eden-carbon','notices::tests::actual_bundled_inventory','--','--ignored','--exact','--test-threads=1')
    } finally { $env:EDEN_TEST_NOTICES = $originalNotices }
    $setup = Join-Path $dest "EDEN-Carbon-Setup-$ver-x64.exe"
    $signature = (Get-AuthenticodeSignature -LiteralPath $setup).Status.ToString()
    if ($signature -ne 'NotSigned') {throw "Review unexpected signature status $signature"}
    $report = [ordered]@{
        product = 'EDEN Carbon'; version = $ver; channel = 'local-test'
        timestamp = [DateTime]::UtcNow.ToString('o'); revision = $commit; tree = $status
        rust = (rustc.exe --version); node = (node.exe -v); python = (py.exe -3.13 -V)
        installerSha256 = (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash.ToLowerInvariant()
        passed = $script:steps; signature = $signature
        scope = 'Standard tests, offline fixtures and verified license inventory. No live model or paid API required. Separate hardware and clean Windows validation required.'
    }
    $report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $dest 'build.json') -Encoding ascii
    Copy-Item -LiteralPath 'docs\RELEASE-NOTES.md' -Destination $dest -Force
    Invoke-CheckedProgram 'SHA256SUMS' 'py.exe' @('-3.13','-B','-c',"import sys; sys.path.insert(0,'tools'); import package; package.checksum()")
    foreach ($line in Get-Content -LiteralPath (Join-Path $dest 'SHA256SUMS')) {
        $hash,$file = $line -split '  ',2
        if ($hash -ne (Get-FileHash -LiteralPath (Join-Path $dest $file)).Hash) {throw "Hash check failed for $file"}
    }
    Write-Output "Local test build verified ($signature). No upload performed."
} finally {
    $env:PSModulePath = $originalModulePath
    Pop-Location
}
