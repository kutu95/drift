# Copy only the small app layer into an existing Drift-portable install.
# Also mirrors to X:\Drift-portable when that drive is available (via assemble-portable.ps1).
# Usage: powershell -ExecutionPolicy Bypass -File scripts\update-portable-app.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$dest = Join-Path (Split-Path $root -Parent) 'Drift-portable'

if (-not (Test-Path (Join-Path $dest 'runtime\electron\electron.exe'))) {
    throw "No runtime found at $dest. Run scripts\assemble-portable.ps1 first (full install)."
}

& (Join-Path $PSScriptRoot 'assemble-portable.ps1') -SkipBuild:$false -SkipRuntime
