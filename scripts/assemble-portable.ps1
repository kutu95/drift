# Layered portable layout: runtime (Electron) + app (small, replaceable on updates).
# Full install:  powershell -ExecutionPolicy Bypass -File scripts\assemble-portable.ps1
# App-only update: powershell -ExecutionPolicy Bypass -File scripts\update-portable-app.ps1

param(
    [switch]$SkipBuild,
    [switch]$SkipRuntime
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$dest = Join-Path (Split-Path $root -Parent) 'Drift-portable'
$stagingDest = "$dest.new"
$electronDist = Join-Path $root 'node_modules\electron\dist'

function Format-Mb([long]$bytes) {
    return [math]::Round($bytes / 1MB, 1)
}

Write-Host "Source: $root"
Write-Host "Target: $dest"
Write-Host ""

if (-not $SkipBuild) {
    Write-Host "Building app ..."
    Push-Location $root
    try {
        npm.cmd run build | Write-Host
        if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }
    }
    finally {
        Pop-Location
    }
    $stale = Join-Path $root 'dist-electron\main\serialManager.js'
    if (Test-Path $stale) { Remove-Item $stale -Force }
}

if (-not $SkipRuntime) {
    if (-not (Test-Path (Join-Path $electronDist 'electron.exe'))) {
        throw "Electron runtime not found. Run npm install in the repo first."
    }
    if (Test-Path $stagingDest) {
        Write-Host "Removing previous staging folder ..."
        Remove-Item $stagingDest -Recurse -Force -ErrorAction SilentlyContinue
    }
}
elseif (-not (Test-Path $dest)) {
    New-Item -ItemType Directory -Path $dest | Out-Null
}

$workDest = if ($SkipRuntime) { $dest } else { $stagingDest }
$appDest = Join-Path $workDest 'app'
$runtimeDest = Join-Path $workDest 'runtime\electron'

New-Item -ItemType Directory -Path $appDest -Force | Out-Null

Write-Host "Copying app payload ..."
foreach ($item in @('dist', 'dist-electron', 'public')) {
    $src = Join-Path $root $item
    if (-not (Test-Path $src)) { continue }
    $target = Join-Path $appDest $item
    if (Test-Path $target) { Remove-Item $target -Recurse -Force }
    Copy-Item $src $target -Recurse -Force
}

Copy-Item (Join-Path $root 'package.runtime.json') (Join-Path $appDest 'package.json') -Force

Write-Host "Installing runtime npm deps (zod only) in app ..."
Push-Location $appDest
try {
    if (Test-Path 'node_modules') { Remove-Item 'node_modules' -Recurse -Force }
    if (Test-Path 'package-lock.json') { Remove-Item 'package-lock.json' -Force }
    npm.cmd install --omit=dev --no-audit --no-fund | Write-Host
    if ($LASTEXITCODE -ne 0) { throw "npm install in app folder failed" }
}
finally {
    Pop-Location
}

if (-not $SkipRuntime) {
    Write-Host "Copying Electron runtime (~340 MB, update only when Electron version changes) ..."
    New-Item -ItemType Directory -Path $runtimeDest -Force | Out-Null
    Copy-Item "$electronDist\*" $runtimeDest -Recurse -Force

    Push-Location $root
    try {
        $electronVersion = (node -e "process.stdout.write(require('./node_modules/electron/package.json').version)" 2>$null)
    }
    finally {
        Pop-Location
    }
    if (-not $electronVersion) { $electronVersion = 'unknown' }
    @{
        electronVersion = $electronVersion
        installedAt = (Get-Date).ToString('o')
    } | ConvertTo-Json | Set-Content (Join-Path $workDest 'runtime\manifest.json') -Encoding UTF8
}

Copy-Item (Join-Path $root 'scripts\portable-start-drift.bat') (Join-Path $workDest 'start-drift.bat') -Force
Copy-Item (Join-Path $root 'scripts\portable-start-drift-exhibition.bat') (Join-Path $workDest 'start-drift-exhibition.bat') -Force
Copy-Item (Join-Path $root 'scripts\portable-start-kinect-bridge.bat') (Join-Path $workDest 'start-kinect-bridge.bat') -Force
Copy-Item (Join-Path $root 'README-DEPLOY.txt') $workDest -Force

$kinectBridgeSrc = Join-Path $root 'kinect-bridge'
$kinectBridgeDest = Join-Path $workDest 'kinect-bridge'
if (Test-Path (Join-Path $kinectBridgeSrc 'DriftKinectBridge.exe')) {
    Write-Host "Copying kinect-bridge payload ..."
    if (Test-Path $kinectBridgeDest) { Remove-Item $kinectBridgeDest -Recurse -Force }
    Copy-Item $kinectBridgeSrc $kinectBridgeDest -Recurse -Force
}
else {
    Write-Host 'Note: kinect-bridge not found - run scripts/copy-kinect-bridge.ps1 before deploy if you need Kinect on the exhibition PC.'
}

if (-not $SkipRuntime) {
    if (Test-Path $dest) {
        $backup = "$dest.old-$(Get-Date -Format 'yyyyMMddHHmmss')"
        Write-Host "Moving existing install aside to $(Split-Path $backup -Leaf) ..."
        if (Test-Path $backup) { Remove-Item $backup -Recurse -Force }
        Move-Item $dest $backup -Force
    }
    if (Test-Path $dest) { throw "Could not move aside existing $dest. Close Drift/Electron and retry." }
    Rename-Item $stagingDest $dest
    $workDest = $dest
    $appDest = Join-Path $workDest 'app'
}

$appBytes = (Get-ChildItem $appDest -Recurse -File | Measure-Object -Property Length -Sum).Sum
$runtimeBytes = if (Test-Path (Join-Path $workDest 'runtime\electron')) {
    (Get-ChildItem (Join-Path $workDest 'runtime\electron') -Recurse -File | Measure-Object -Property Length -Sum).Sum
} else { 0 }
$totalBytes = (Get-ChildItem $workDest -Recurse -File | Measure-Object -Property Length -Sum).Sum

Write-Host ""
Write-Host "Done. Portable package ready at:"
Write-Host "  $workDest"
Write-Host ""
Write-Host "Sizes:"
Write-Host ("  app/      {0} MB  (replace on most updates)" -f (Format-Mb $appBytes))
if ($runtimeBytes -gt 0) {
    Write-Host ("  runtime/  {0} MB  (Electron only, rarely changes)" -f (Format-Mb $runtimeBytes))
}
Write-Host ("  total     {0} MB" -f (Format-Mb $totalBytes))
Write-Host ""
Write-Host 'Run start-drift.bat. For app-only updates use scripts/update-portable-app.ps1'

# Mirror full/updated install to X:\Drift-portable when that drive is available.
$mirrorDest = 'X:\Drift-portable'
if (Test-Path 'X:\') {
    Write-Host ""
    Write-Host "Mirroring to $mirrorDest ..."
    New-Item -ItemType Directory -Path $mirrorDest -Force | Out-Null
    $items = if ($SkipRuntime) {
        @('app', 'kinect-bridge', 'start-drift.bat', 'start-drift-exhibition.bat', 'start-kinect-bridge.bat', 'start-drift-safe.bat', 'README-DEPLOY.txt')
    } else {
        @('app', 'runtime', 'kinect-bridge', 'start-drift.bat', 'start-drift-exhibition.bat', 'start-kinect-bridge.bat', 'start-drift-safe.bat', 'README-DEPLOY.txt')
    }
    foreach ($item in $items) {
        $src = Join-Path $workDest $item
        if (-not (Test-Path $src)) { continue }
        $target = Join-Path $mirrorDest $item
        if (Test-Path $src -PathType Container) {
            New-Item -ItemType Directory -Path $target -Force | Out-Null
            # /E copy subdirs, /NFL /NDL quieter, /R:2 /W:2 retry for USB flakiness
            # Robocopy exit codes 0-7 are success/partial success
            & robocopy $src $target /E /NFL /NDL /NJH /NJS /NC /NS /NP /R:2 /W:2 | Out-Null
            if ($LASTEXITCODE -ge 8) {
                throw "Failed mirroring $item to $mirrorDest (robocopy exit $LASTEXITCODE)"
            }
        }
        else {
            Copy-Item $src $target -Force
        }
        Write-Host "  synced $item"
    }
    Write-Host "Mirror ready at $mirrorDest"
}
else {
    Write-Host ""
    Write-Host "Note: X:\ not available - skipped mirror to X:\Drift-portable"
}
