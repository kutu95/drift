# Copy DriftKinectBridge build output into portable kinect-bridge folders.
# Run on the build PC after building the bridge in Visual Studio.
#
#   powershell -ExecutionPolicy Bypass -File scripts\copy-kinect-bridge.ps1
#
# Optional:
#   -Source "D:\build\DriftKinectBridge\bin\Debug"
#   -SkipDevCopy

param(
    [string]$Source = (Join-Path $env:USERPROFILE 'OneDrive\Documents\Kinect\DriftKinectBridge\bin\Debug'),
    [switch]$SkipDevCopy
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$portableDest = Join-Path (Split-Path $root -Parent) 'Drift-portable\kinect-bridge'
$devDest = Join-Path $root 'kinect-bridge'

if (-not (Test-Path (Join-Path $Source 'DriftKinectBridge.exe'))) {
    throw "DriftKinectBridge.exe not found in: $Source`nBuild the bridge in Visual Studio first, or pass -Source."
}

function Copy-BridgePayload([string]$dest) {
    New-Item -ItemType Directory -Path $dest -Force | Out-Null
    $patterns = @('DriftKinectBridge.exe', 'DriftKinectBridge.exe.config', 'kinect-config.json', '*.dll')
    foreach ($pattern in $patterns) {
        Get-ChildItem -Path $Source -Filter $pattern -File -ErrorAction SilentlyContinue | ForEach-Object {
            Copy-Item $_.FullName (Join-Path $dest $_.Name) -Force
        }
    }

    $kinectDllCandidates = @(
        $env:KINECTSDK20_DIR,
        'C:\Program Files\Microsoft SDKs\Kinect\v2.0_1409',
        'C:\Program Files\Microsoft SDKs\Kinect\v2.0'
    ) | Where-Object { $_ } | ForEach-Object {
        Join-Path $_ 'Assemblies\Microsoft.Kinect.dll'
    }

    foreach ($candidate in $kinectDllCandidates) {
        if (Test-Path $candidate) {
            Copy-Item $candidate (Join-Path $dest 'Microsoft.Kinect.dll') -Force
            break
        }
    }
}

Write-Host "Source: $Source"
Write-Host "Copying to: $portableDest"
Copy-BridgePayload $portableDest

if (-not $SkipDevCopy) {
    Write-Host "Copying to: $devDest"
    Copy-BridgePayload $devDest
}

Write-Host ''
Write-Host 'Done. kinect-bridge payload is ready for portable deployment.'
Write-Host 'Exhibition PC still needs Kinect for Windows SDK 2.0 installed once.'
