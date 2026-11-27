param([string]$ExpectedVersion = "")

$ErrorActionPreference = "Stop"
$MainProject = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$InstallerProject = $PSScriptRoot
$UninstallerProject = Join-Path $MainProject "uninstaller"
$PayloadZip = Join-Path $InstallerProject "src-tauri\payload.zip"
$runId = [guid]::NewGuid().ToString("N")
$TempDir = Join-Path $env:TEMP "luanzhi-payload-$runId"
$StagedPayloadZip = "$PayloadZip.$runId.tmp"
$mainCargo = Join-Path $MainProject "src-tauri\Cargo.toml"

if (-not $ExpectedVersion) {
    $versionMatch = [regex]::Match((Get-Content -LiteralPath $mainCargo -Raw -Encoding UTF8), '(?m)^version\s*=\s*"([^"]+)"')
    if (-not $versionMatch.Success) { throw "Cannot read main application version from $mainCargo" }
    $ExpectedVersion = $versionMatch.Groups[1].Value
}

function Assert-ExecutableVersion([string]$Path, [string]$Expected) {
    $file = Get-Item -LiteralPath $Path -ErrorAction Stop
    $versions = @($file.VersionInfo.FileVersion, $file.VersionInfo.ProductVersion) |
        Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
        ForEach-Object { [regex]::Match($_, '^\d+\.\d+\.\d+').Value } |
        Where-Object { $_ }

    if ($Expected -notin $versions) {
        throw "$Path version does not match expected $Expected (found: $($versions -join ', '))"
    }
}

function Get-StreamSha256([System.IO.Stream]$Stream) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        return [Convert]::ToHexString($sha.ComputeHash($Stream))
    } finally {
        $sha.Dispose()
    }
}

try {
& (Join-Path $MainProject "scripts\ensure-nvidia-profile-inspector.ps1")

Write-Host "=== Creating payload archive ===" -ForegroundColor Cyan

New-Item -ItemType Directory -Path $TempDir -Force | Out-Null

# 1. Main exe
$mainExe = Join-Path $MainProject "src-tauri\target\release\luanzhi.exe"
Assert-ExecutableVersion $mainExe $ExpectedVersion
Copy-Item -LiteralPath $mainExe -Destination $TempDir
Write-Host "  [OK] luanzhi.exe ($ExpectedVersion)"

# 2. Tauri runtime resources
$appResources = "$MainProject\src-tauri\resources"
if (Test-Path $appResources) {
    New-Item -ItemType Directory -Path "$TempDir\resources" -Force | Out-Null
    Copy-Item "$appResources\*" "$TempDir\resources\" -Recurse -Force
    Write-Host "  [OK] resources/*"
}

# 3. Power plans
$powerPlans = "$MainProject\power-plans"
if (Test-Path $powerPlans) {
    New-Item -ItemType Directory -Path "$TempDir\power-plans" -Force | Out-Null
    Copy-Item "$powerPlans\*" "$TempDir\power-plans\" -Recurse -Force
    Write-Host "  [OK] power-plans/*"
}

# 4. Monitor files
$monitorDir = "$MainProject\monitor\bin\Release\net48"
if (Test-Path $monitorDir) {
    New-Item -ItemType Directory -Path "$TempDir\monitor" -Force | Out-Null
    Copy-Item "$monitorDir\*" "$TempDir\monitor\" -Recurse -Force
    Write-Host "  [OK] monitor/*"
}

# 5. AQ registry tweak files (apply)
$aqRegistry = "$MainProject\aq_registry"
if (Test-Path $aqRegistry) {
    New-Item -ItemType Directory -Path "$TempDir\aq_registry" -Force | Out-Null
    Copy-Item "$aqRegistry\*" "$TempDir\aq_registry\" -Recurse -Force
    Write-Host "  [OK] aq_registry/*"
}

# 6. AQ registry tweak files (restore)
$aqRegistryRestore = "$MainProject\aq_registry_restore"
if (Test-Path $aqRegistryRestore) {
    New-Item -ItemType Directory -Path "$TempDir\aq_registry_restore" -Force | Out-Null
    Copy-Item "$aqRegistryRestore\*" "$TempDir\aq_registry_restore\" -Recurse -Force
    Write-Host "  [OK] aq_registry_restore/*"
}

# 7. Flat root files
$rootFiles = @(
    "nvidiaProfileInspector.exe",
    "nvidiaProfileInspector.exe.config",
    "Reference.xml",
    "NVIDIA-Profile-Inspector-LICENSE.txt",
    "PawnIO_setup.exe"
)
foreach ($file in $rootFiles) {
    $src = "$MainProject\$file"
    if (Test-Path $src) {
        Copy-Item $src $TempDir\
        Write-Host "  [OK] $file"
    } else {
        Write-Warning "  [WARN] $file not found (skipping)"
    }
}

# 8. NVAPI lib
$nvapiDir = "$TempDir\R560-developer\amd64"
New-Item -ItemType Directory -Path $nvapiDir -Force | Out-Null
$nvapiLib = "$MainProject\R560-developer\amd64\nvapi64.lib"
if (Test-Path $nvapiLib) {
    Copy-Item $nvapiLib $nvapiDir\
    Write-Host "  [OK] R560-developer/amd64/nvapi64.lib"
} else {
    Write-Warning "  [WARN] nvapi64.lib not found (skipping)"
}

# 9. Uninstaller
$uninstExe = Join-Path $UninstallerProject "src-tauri\target\release\luanzhi-uninstaller.exe"
if (-not (Test-Path -LiteralPath $uninstExe -PathType Leaf)) {
    throw "Uninstaller executable not found: $uninstExe"
}
Copy-Item -LiteralPath $uninstExe -Destination $TempDir
Write-Host "  [OK] luanzhi-uninstaller.exe"

# 10. Create ZIP
Write-Host "`nCompressing payload..." -ForegroundColor Cyan
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($TempDir, $StagedPayloadZip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

$archive = [System.IO.Compression.ZipFile]::OpenRead($StagedPayloadZip)
try {
    foreach ($sourceFile in @($mainExe, $uninstExe)) {
        $entryName = [System.IO.Path]::GetFileName($sourceFile)
        $entry = $archive.GetEntry($entryName)
        if ($null -eq $entry) { throw "Payload is missing required file: $entryName" }

        $source = Get-Item -LiteralPath $sourceFile
        if ($entry.Length -ne $source.Length) { throw "Payload size mismatch for $entryName" }

        $sourceHash = (Get-FileHash -LiteralPath $sourceFile -Algorithm SHA256).Hash
        $entryStream = $entry.Open()
        try {
            $entryHash = Get-StreamSha256 $entryStream
        } finally {
            $entryStream.Dispose()
        }
        if ($sourceHash -ne $entryHash) { throw "Payload hash mismatch for $entryName" }
    }
} finally {
    $archive.Dispose()
}

[System.IO.File]::Move($StagedPayloadZip, $PayloadZip, $true)

$zipSize = (Get-Item -LiteralPath $PayloadZip).Length
$fileCount = (Get-ChildItem $TempDir -Recurse -File | Measure-Object).Count
Write-Host "  [DONE] $fileCount files -> payload.zip, $('{0:N1}' -f ($zipSize / 1MB)) MB" -ForegroundColor Green
} finally {
    $tempRoot = [System.IO.Path]::GetFullPath($env:TEMP).TrimEnd('\')
    if (Test-Path -LiteralPath $TempDir) {
        $resolvedTempDir = [System.IO.Path]::GetFullPath($TempDir).TrimEnd('\')
        if ([System.IO.Path]::GetDirectoryName($resolvedTempDir) -ne $tempRoot) {
            throw "Refusing to clean payload staging outside the temp directory: $resolvedTempDir"
        }
        Remove-Item -LiteralPath $resolvedTempDir -Recurse -Force
    }
    if (Test-Path -LiteralPath $StagedPayloadZip) {
        Remove-Item -LiteralPath $StagedPayloadZip -Force
    }
}
