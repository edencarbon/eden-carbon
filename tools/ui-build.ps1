# Instrumented Windows WebView test builds are only allowed under .local.
# Never use this output in the release directory.
$ErrorActionPreference='Stop'
. "$PSScriptRoot\env.ps1"
$qaRoot=Join-Path $root '.local\qa'
$dest=Join-Path $qaRoot 'build'
New-Item -ItemType Directory -Force -Path $dest|Out-Null
$cfg=Get-Content -Raw -Encoding utf8 -LiteralPath 'src-tauri\tauri.conf.json'|ConvertFrom-Json
$cfg.app.windows[0] | Add-Member -NotePropertyName visible -NotePropertyValue $false -Force
$cfg.app.windows[0] | Add-Member -NotePropertyName focus -NotePropertyValue $false -Force
$cfg.app.windows[0].additionalBrowserArgs='--autoplay-policy=user-gesture-required --remote-debugging-port=0 --remote-debugging-address=127.0.0.1'
$cfg.app.windows[0] | Add-Member -NotePropertyName dataDirectory -NotePropertyValue 'local.eden.carbon.diag'
$env:TAURI_CONFIG=@{app=@{windows=$cfg.app.windows}} | ConvertTo-Json -Compress -Depth 10
try{
 npm.cmd run build
 if ($LASTEXITCODE) {throw 'Frontend build failed'}
 cargo build --manifest-path src-tauri/Cargo.toml --release --locked --bin eden-carbon
 if ($LASTEXITCODE) {throw 'Native build failed'}
 $release=Join-Path $env:CARGO_TARGET_DIR 'release'
 Copy-Item -LiteralPath (Join-Path $release 'eden-carbon.exe') -Destination (Join-Path $dest 'EDEN Carbon QA.exe')
 Copy-Item -LiteralPath (Join-Path $release 'WebView2Loader.dll') -Destination $dest
 Copy-Item -LiteralPath (Join-Path $root 'src-tauri\resources\engine') -Destination $dest -Recurse -Force
 Set-Content -LiteralPath (Join-Path $qaRoot 'instrumented.sha256') -Value (Get-FileHash (Join-Path $dest 'EDEN Carbon QA.exe')).Hash -Encoding ascii
} finally {
 Remove-Item Env:\TAURI_CONFIG -ErrorAction SilentlyContinue
}
