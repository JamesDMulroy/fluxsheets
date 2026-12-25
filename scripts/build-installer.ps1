<#
Release-build wrapper: runs the Tauri NSIS build, locates the installer
produced by THIS run deterministically, and (only when a cert thumbprint is
supplied) signs it with signtool using SHA-256 digest and timestamp digest
algorithms.


Usage:
  scripts\build-installer.ps1 [-CertThumbprint <sha1-thumbprint>] [-TimestampUrl <url>] [-DryRun]

No -CertThumbprint: builds (or dry-runs); a completed build reports unsigned,
  writes BUILD-INFO.json, and exits 0.
With -CertThumbprint: fails if signtool, signing, or signature verification fails.
-DryRun: builds no installer and signs nothing; only prints the commands that
  would run, so the wiring can be validated without a full Tauri build.
#>
[CmdletBinding()]
param(
    [string]$CertThumbprint,
    [string]$TimestampUrl = "http://timestamp.digicert.com",
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$AppDir = Join-Path $RepoRoot "app"

function Get-TauriTargetDir {
    if ($env:CARGO_TARGET_DIR) {
        return $env:CARGO_TARGET_DIR
    }
    return Join-Path $AppDir "src-tauri\target"
}

function Get-NsisBundleDir {
    param([string]$TargetDir)
    return Join-Path $TargetDir "release\bundle\nsis"
}

function Find-NsisInstaller {
    param([string]$BundleDir)
    if (-not (Test-Path $BundleDir)) {
        return @()
    }
    return @(Get-ChildItem -Path $BundleDir -Filter "*-setup.exe" -Recurse -File -ErrorAction SilentlyContinue)
}

function Find-SignTool {
    $cmd = Get-Command "signtool.exe" -ErrorAction SilentlyContinue
    if ($cmd) {
        return $cmd.Source
    }
    $kitsRoots = @(
        "${env:ProgramFiles(x86)}\Windows Kits\10\bin",
        "${env:ProgramFiles}\Windows Kits\10\bin"
    ) | Where-Object { $_ -and (Test-Path $_) }

    foreach ($root in $kitsRoots) {
        $found = Get-ChildItem -Path $root -Filter "signtool.exe" -Recurse -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -match "\\x64\\" } |
            Sort-Object FullName -Descending |
            Select-Object -First 1
        if ($found) {
            return $found.FullName
        }
    }
    return $null
}

$TargetDir = Get-TauriTargetDir
$BundleDir = Get-NsisBundleDir -TargetDir $TargetDir

# NSIS-only Tauri build, invoked directly (never via Invoke-Expression).
$npmArgs = @("run", "tauri", "--", "build", "--bundles", "nsis")
$buildCommandDisplay = "npm $($npmArgs -join ' ')"

Write-Host "FluxSheets installer build"
Write-Host "  App dir:    $AppDir"
Write-Host "  Target dir: $TargetDir"
Write-Host "  Bundle dir: $BundleDir"
Write-Host "  Build cmd:  $buildCommandDisplay (cwd: $AppDir)"

$buildStartUtc = $null
if ($DryRun) {
    Write-Host ""
    Write-Host "[dry-run] Would build:"
    Write-Host "  (cd `"$AppDir`" && $buildCommandDisplay)"
} else {
    Write-Host ""
    Write-Host "Building NSIS installer..."
    $buildStartUtc = (Get-Date).ToUniversalTime()
    Write-Host "  Build started (UTC): $buildStartUtc"
    Push-Location $AppDir
    try {
        & npm @npmArgs
        if ($LASTEXITCODE -ne 0) {
            throw "Tauri build failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

# --- Locate the installer produced by THIS run (exactly one required) -------
$installer = $null
if (-not $DryRun) {
    $candidates = @(Find-NsisInstaller -BundleDir $BundleDir |
        Where-Object { $_.LastWriteTimeUtc -ge $buildStartUtc })
    if ($candidates.Count -eq 0) {
        Write-Error "Build succeeded but no NSIS installer (*-setup.exe) produced or refreshed by this run (since $buildStartUtc UTC) was found under: $BundleDir"
        exit 1
    }
    if ($candidates.Count -gt 1) {
        Write-Error "Multiple NSIS installers produced by this run were found under $BundleDir - cannot select unambiguously: $($candidates.FullName -join ', ')"
        exit 1
    }
    $installer = $candidates[0]
    Write-Host "Installer: $($installer.FullName)"
}

# --- Signing (deliberate no-op unless a thumbprint is supplied) -------------
if (-not $CertThumbprint) {
    Write-Host ""
    if ($DryRun) {
        Write-Host "UNSIGNED BUILD: no code-signing certificate was used."
        exit 0
    }
    $sha256 = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $buildInfo = [ordered]@{
        app = "FluxSheets"
        version = (Get-Content -LiteralPath (Join-Path $AppDir "src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json).version
        signed = $false
        installer = $installer.Name
        sha256 = $sha256
    }
    $buildInfoPath = Join-Path $installer.DirectoryName "BUILD-INFO.json"
    $buildInfo | ConvertTo-Json | Set-Content -LiteralPath $buildInfoPath -Encoding UTF8
    Write-Host "UNSIGNED BUILD: no code-signing certificate was used."
    Write-Host "Build info: $buildInfoPath"
    exit 0
}

Write-Host ""
Write-Host "Cert thumbprint supplied - preparing to sign."

$signtool = Find-SignTool
if (-not $signtool -and -not $DryRun) {
    Write-Error "-CertThumbprint was supplied but signtool.exe was not found (checked PATH and Windows 10 Kits). Install the Windows SDK signing tools or add signtool to PATH."
    exit 1
}
$signtoolDisplay = if ($signtool) { $signtool } else { "signtool.exe" }
Write-Host "  signtool:   $signtoolDisplay"

$installerPathForCommand = if ($installer) { $installer.FullName } else { Join-Path $BundleDir "<installer>-setup.exe" }

$signArgs = @(
    "sign",
    "/sha1", $CertThumbprint,
    "/fd", "SHA256",
    "/td", "SHA256",
    "/tr", $TimestampUrl,
    $installerPathForCommand
)

if ($DryRun) {
    Write-Host ""
    Write-Host "[dry-run] Would sign:"
    Write-Host "  `"$signtoolDisplay`" $($signArgs -join ' ')"
    exit 0
}

Write-Host ""
Write-Host "Signing installer..."
& $signtool @signArgs
if ($LASTEXITCODE -ne 0) {
    Write-Error "signtool sign failed with exit code $LASTEXITCODE"
    exit 1
}

$verifyArgs = @("verify", "/pa", $installerPathForCommand)
Write-Host "Verifying installer signature..."
& $signtool @verifyArgs
if ($LASTEXITCODE -ne 0) {
    Write-Error "signtool verify failed with exit code $LASTEXITCODE"
    exit 1
}

$sha256 = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
$buildInfo = [ordered]@{
    app = "FluxSheets"
    version = (Get-Content -LiteralPath (Join-Path $AppDir "src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json).version
    signed = $true
    installer = $installer.Name
    sha256 = $sha256
}
$buildInfoPath = Join-Path $installer.DirectoryName "BUILD-INFO.json"
$buildInfo | ConvertTo-Json | Set-Content -LiteralPath $buildInfoPath -Encoding UTF8

Write-Host "Signed OK: $($installer.FullName)"
Write-Host "Build info: $buildInfoPath"
exit 0
