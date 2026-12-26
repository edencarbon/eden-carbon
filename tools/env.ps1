$root = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$env:CARGO_HOME = Join-Path $root '.local\cargo'
$env:PATH = "$root\.local\rust\bin;$root\.local\rust\lib\rustlib\x86_64-pc-windows-gnu\bin;$root\.local\w64devkit\bin;$env:PATH"
if (!$env:CARGO_BUILD_JOBS) { $env:CARGO_BUILD_JOBS = '2' }
$env:CARGO_TARGET_DIR = "$root\.local\target"
$env:CARGO_PROFILE_DEV_DEBUG = "0"
$env:RUST_BACKTRACE = '0'

if (Test-Path "$root\.local\rust\bin\rustc.exe") {
  New-Item -ItemType Directory -Force -Path "$root\.local\wrappers" | Out-Null
  $env:RC = "$root\.local\wrappers\windres.exe"
  $env:PATH = "$root\.local\wrappers;$env:PATH"
  if (!(Test-Path -LiteralPath $env:RC) -or (Get-Item "$root\tools\windres.rs").LastWriteTime -gt (Get-Item $env:RC).LastWriteTime) {
    rustc -C link-self-contained=yes "$root\tools\windres.rs" -o $env:RC
    if ($LASTEXITCODE) { throw 'Resource compiler failed' }
  }
  $env:CARGO_ENCODED_RUSTFLAGS = @('-Clink-self-contained=yes', "--remap-path-prefix=$root=eden-carbon") -join [char]31
  $env:EDEN_GNU_TIME64_ALIAS = '1'
}
