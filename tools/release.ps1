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
    function Invoke-CheckedProgram([string]$Label, [string]$Command, [string[]]$Arguments, [string]$ExpectedRustTest) {
        Write-Host "== $Label =="
        if ($ExpectedRustTest) {
            # Cargo also exits successfully when an exact filter selects zero tests.
            $testOutput = @(& $Command @Arguments)
            $testOutput | Write-Output
        } else {
            & $Command @Arguments
        }
        if ($LASTEXITCODE -ne 0) {throw "$Label returned $LASTEXITCODE"}
        if ($ExpectedRustTest) {
            $summary = @($testOutput -cmatch '^test result:')
            if ($testOutput -cnotcontains "test $ExpectedRustTest ... ok" -or
                $summary.Count -ne 1 -or $summary[0] -cnotmatch '^test result: ok\. 1 passed; 0 failed; 0 ignored;') {
                throw "$Label did not confirm one passing test named $ExpectedRustTest"
            }
        }
        $script:steps += $Label
    }
    function Get-EdenToolVersion([string]$Command, [string[]]$Arguments) {
        $result = & $Command @Arguments
        if ($LASTEXITCODE -ne 0 -or $result -isnot [string] -or [string]::IsNullOrWhiteSpace($result)) {
            throw "Cannot record the version of $Command"
        }
        return $result
    }
    $script:steps = @()
    $ver = (Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json).version
    function Get-EdenReleaseSource {
        # Inspect the directory entry, including a worktree's .git pointer file.
        $marker = Get-ChildItem -LiteralPath '.' -Filter '.git' -Force -ErrorAction Stop |
            Where-Object { $_.Name -eq '.git' }
        if (!$marker) {
            return [pscustomobject]@{ revision = 'source archive'; tree = 'unverified' }
        }
        $git = Get-Command -Name 'git.exe' -CommandType Application -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if (!$git) {throw 'Cannot read this checkout. Git for Windows is required.'}
        # A broken .git directory must not silently select a parent checkout.
        $prefix = & $git.Path rev-parse --show-prefix
        if ($LASTEXITCODE -ne 0 -or $prefix) {throw 'Cannot verify the Git repository root'}
        $revision = & $git.Path rev-parse --verify 'HEAD^{commit}'
        if ($LASTEXITCODE -ne 0 -or $revision -isnot [string] -or $revision -cnotmatch '^(?:[0-9a-f]{40}|[0-9a-f]{64})$') {
            throw 'Cannot determine the Git revision'
        }
        $changes = & $git.Path --no-optional-locks status --porcelain --untracked-files=normal
        if ($LASTEXITCODE -ne 0) {throw 'Cannot determine the Git working tree status'}
        $tree = if ($changes) { 'local changes' } else { 'clean' }
        return [pscustomobject]@{ revision = $revision; tree = $tree }
    }
    $source = Get-EdenReleaseSource
    $commit = $source.revision
    $status = $source.tree
    Invoke-CheckedProgram 'Engine file verification' 'py.exe' @('-3.13','-B','tools/engine.py')
    Invoke-CheckedProgram 'TypeScript and production UI' 'npm.cmd' @('run','build')
    Invoke-CheckedProgram 'Offline UI fixtures' 'node.exe' @('tests/offline.mjs')
    Invoke-CheckedProgram 'Package file and documentation checks' 'py.exe' @('-3.13','-B','tests/release_files.py')
    Invoke-CheckedProgram 'Local preview checks' 'py.exe' @('-3.13','-B','tests/check_preview.py')
    Invoke-CheckedProgram 'Rust checks' 'cargo.exe' @('test','--manifest-path','src-tauri/Cargo.toml','--release','--locked','--','--test-threads=1')
    Invoke-CheckedProgram 'Rust production build' 'cargo.exe' @('build','--manifest-path','src-tauri/Cargo.toml','--release','--locked')
    if ($TestLifecycle) {
        Invoke-CheckedProgram 'Isolated installer' 'py.exe' @('-3.13','-B','tools/package.py','--test-installation')
        & "$PSScriptRoot\..\tests\setup-cycle.ps1"
        if (!$?) {throw 'Lifecycle test failed'}
        $script:steps += 'Isolated install, repairs, uninstall and reinstall'
    }
    # Keep the existing preview visible until this exact candidate passes every check.
    $stageId = [Guid]::NewGuid().ToString('N')
    $dest = Join-Path $root ".local\release-work\$stageId\files"
    Invoke-CheckedProgram 'NSIS, notices and manifest' 'py.exe' @('-3.13','-B','tools/package.py','--stage',$stageId)
    $originalNotices = $env:EDEN_TEST_NOTICES
    try {
        $env:EDEN_TEST_NOTICES = $dest
        $inventoryTest = 'notices::tests::actual_bundled_inventory'
        Invoke-CheckedProgram 'Bundled license inventory' 'cargo.exe' @(
            'test','--manifest-path','src-tauri/Cargo.toml','--release','--locked','--bin','eden-carbon',
            $inventoryTest,'--','--ignored','--exact','--test-threads=1','--format=pretty','--color=never'
        ) -ExpectedRustTest $inventoryTest
    } finally { $env:EDEN_TEST_NOTICES = $originalNotices }
    $setup = Join-Path $dest "EDEN-Carbon-Setup-$ver-x64.exe"
    $signature = (Get-AuthenticodeSignature -LiteralPath $setup).Status.ToString()
    if ($signature -ne 'NotSigned') {throw "Review unexpected signature status $signature"}
    $report = [ordered]@{
        product = 'EDEN Carbon'; version = $ver; channel = 'local-test'
        timestamp = [DateTime]::UtcNow.ToString('o'); revision = $commit; tree = $status
        rust = (Get-EdenToolVersion 'rustc.exe' @('--version'))
        node = (Get-EdenToolVersion 'node.exe' @('-v'))
        python = (Get-EdenToolVersion 'py.exe' @('-3.13','-V'))
        installerSha256 = (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash.ToLowerInvariant()
        passed = $script:steps; signature = $signature
        scope = 'Standard tests, offline fixtures and verified license inventory. No live model or paid API required. Separate hardware and clean Windows validation required.'
    }
    $report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $dest 'build.json') -Encoding ascii
    Copy-Item -LiteralPath 'docs\RELEASE-NOTES.md' -Destination $dest -Force
    Invoke-CheckedProgram 'SHA256SUMS' 'py.exe' @('-3.13','-B','tools/package.py','--checksum',$stageId)
    foreach ($line in Get-Content -LiteralPath (Join-Path $dest 'SHA256SUMS')) {
        $hash,$file = $line -split '  ',2
        if ($hash -ne (Get-FileHash -LiteralPath (Join-Path $dest $file)).Hash) {throw "Hash check failed for $file"}
    }
    $finalSource = Get-EdenReleaseSource
    if ($finalSource.revision -cne $commit -or $finalSource.tree -cne $status) {
        throw 'The source revision or checkout state changed during preparation. The candidate remains in staging.'
    }
    Invoke-CheckedProgram 'Promote verified local preview' 'py.exe' @('-3.13','-B','tools/package.py','--promote',$stageId)
    Write-Output "Local test build verified ($signature). No upload performed."
} finally {
    $env:PSModulePath = $originalModulePath
    Pop-Location
}
