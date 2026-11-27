param()

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$InstallerProject = $PSScriptRoot
$UninstallerProject = Join-Path $ProjectRoot "uninstaller"
$ArtifactsRoot = Join-Path (Split-Path $ProjectRoot -Parent) "artifacts"
$projectDrive = [System.IO.DriveInfo]::new([System.IO.Path]::GetPathRoot($ProjectRoot))
if ($projectDrive.AvailableFreeSpace -lt 4GB) {
    throw "At least 4 GB must be free on $($projectDrive.Name) before building the installer."
}

function Get-CargoVersion([string]$Path) {
    $content = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
    $match = [regex]::Match($content, '(?m)^version\s*=\s*"([^"]+)"')
    if (-not $match.Success) { throw "Cannot read package version from $Path" }
    return $match.Groups[1].Value
}

function Assert-Version([string]$Label, [string]$Actual, [string]$Expected) {
    if ($Actual -ne $Expected) {
        throw "$Label version $Actual does not match main app version $Expected"
    }
}

function Assert-ExecutableVersion([string]$Path, [string]$Expected) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "Build output not found: $Path"
    }

    $file = Get-Item -LiteralPath $Path
    $versions = @($file.VersionInfo.FileVersion, $file.VersionInfo.ProductVersion) |
        Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
        ForEach-Object { [regex]::Match($_, '^\d+\.\d+\.\d+').Value } |
        Where-Object { $_ }

    if ($Expected -notin $versions) {
        throw "$Path version does not match expected $Expected (found: $($versions -join ', '))"
    }
}

function Invoke-Npm([string]$WorkingDirectory, [string[]]$Arguments) {
    Push-Location $WorkingDirectory
    try {
        & npm @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "npm $($Arguments -join ' ') failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

$version = Get-CargoVersion (Join-Path $ProjectRoot "src-tauri\Cargo.toml")
Write-Host "Main app version: $version" -ForegroundColor Cyan

Assert-Version "Main package.json" `
    ((Get-Content -LiteralPath (Join-Path $ProjectRoot "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json).version) `
    $version
Assert-Version "Main Tauri config" `
    ((Get-Content -LiteralPath (Join-Path $ProjectRoot "src-tauri\tauri.conf.json") -Raw -Encoding UTF8 | ConvertFrom-Json).version) `
    $version
Assert-Version "Installer Cargo.toml" `
    (Get-CargoVersion (Join-Path $InstallerProject "src-tauri\Cargo.toml")) `
    $version
Assert-Version "Installer package.json" `
    ((Get-Content -LiteralPath (Join-Path $InstallerProject "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json).version) `
    $version
Assert-Version "Installer Tauri config" `
    ((Get-Content -LiteralPath (Join-Path $InstallerProject "src-tauri\tauri.conf.json") -Raw -Encoding UTF8 | ConvertFrom-Json).version) `
    $version

New-Item -ItemType Directory -Path $ArtifactsRoot -Force | Out-Null
$buildId = [guid]::NewGuid().ToString("N")
$frontendBuildRoot = Join-Path $ArtifactsRoot "installer-build-$buildId"
$frontendOutputPath = Join-Path $frontendBuildRoot "frontend"
$frontendOutput = "../artifacts/installer-build-$buildId/frontend"
$frontendDist = "../../artifacts/installer-build-$buildId/frontend"
$frontendConfig = @{
    build = @{
        frontendDist = $frontendDist
        beforeBuildCommand = "npm run build -- --outDir $frontendOutput --emptyOutDir"
    }
} | ConvertTo-Json -Compress

if (Test-Path -LiteralPath $frontendBuildRoot) {
    throw "Build output already exists: $frontendBuildRoot"
}
New-Item -ItemType Directory -Path $frontendOutputPath -Force | Out-Null

try {
    Write-Host "Building main application..." -ForegroundColor Cyan
    Invoke-Npm $ProjectRoot @("run", "tauri:build", "--", "--config", $frontendConfig)
    $mainExe = Join-Path $ProjectRoot "src-tauri\target\release\luanzhi.exe"
    Assert-ExecutableVersion $mainExe $version

    Write-Host "Building uninstaller..." -ForegroundColor Cyan
    Invoke-Npm $UninstallerProject @("run", "tauri:build")
    $uninstallerExe = Join-Path $UninstallerProject "src-tauri\target\release\luanzhi-uninstaller.exe"
    if (-not (Test-Path -LiteralPath $uninstallerExe -PathType Leaf)) {
        throw "Uninstaller build output not found: $uninstallerExe"
    }

    Write-Host "Packaging verified application payload..." -ForegroundColor Cyan
    & (Join-Path $InstallerProject "pack-payload.ps1") -ExpectedVersion $version

    Write-Host "Building installer..." -ForegroundColor Cyan
    Invoke-Npm $InstallerProject @("run", "tauri:build")

    $builtExe = Join-Path $InstallerProject "src-tauri\target\release\luanzhi-installer.exe"
    Assert-ExecutableVersion $builtExe $version

    $outputName = "LuanzhiToolbox_${version}_Windows_x86_64.exe"
    $outputPath = Join-Path $InstallerProject $outputName
    $stagedOutputPath = "$outputPath.$buildId.tmp"
    Copy-Item -LiteralPath $builtExe -Destination $stagedOutputPath
    Assert-ExecutableVersion $stagedOutputPath $version
    [System.IO.File]::Move($stagedOutputPath, $outputPath, $true)

    $size = (Get-Item -LiteralPath $outputPath).Length
    Write-Host "`n=== SUCCESS ===" -ForegroundColor Green
    Write-Host "Output: $outputPath" -ForegroundColor Green
    Write-Host "Size: $('{0:N1}' -f ($size / 1MB)) MB" -ForegroundColor Green
} finally {
    if (Test-Path -LiteralPath $frontendBuildRoot) {
        $resolvedArtifacts = [System.IO.Path]::GetFullPath($ArtifactsRoot).TrimEnd('\')
        $resolvedBuildRoot = [System.IO.Path]::GetFullPath($frontendBuildRoot).TrimEnd('\')
        if ([System.IO.Path]::GetDirectoryName($resolvedBuildRoot) -ne $resolvedArtifacts) {
            throw "Refusing to clean build output outside the artifacts directory: $resolvedBuildRoot"
        }
        Remove-Item -LiteralPath $resolvedBuildRoot -Recurse -Force
    }
}
