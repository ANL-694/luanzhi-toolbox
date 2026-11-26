[CmdletBinding()]
param(
    [string]$SourcePath = $env:HARMONICA_PROJECT_PATH
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($SourcePath)) {
    throw "Set HARMONICA_PROJECT_PATH or pass -SourcePath with the HarmonicaScript checkout."
}

$sourceRoot = (Resolve-Path -LiteralPath $SourcePath).Path
$projectFile = Join-Path $sourceRoot "src\HarmonicaScript.Cli\HarmonicaScript.Cli.csproj"
if (-not (Test-Path -LiteralPath $projectFile)) {
    throw "The selected directory does not contain the HarmonicaScript CLI project."
}

$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$resourceRoot = Join-Path $repoRoot "src-tauri\resources\harmonica"
$stagingRoot = Join-Path ([System.IO.Path]::GetTempPath()) "luanzhi-hsc-$([Guid]::NewGuid().ToString('N'))"
$stagedExecutable = Join-Path $stagingRoot "hsc.exe"
$stagedLicense = Join-Path $stagingRoot "LICENSE"
$resourceExecutable = Join-Path $resourceRoot "hsc.exe"

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw ".NET 10 SDK is required to build the HarmonicaScript CLI."
}

New-Item -ItemType Directory -Path $stagingRoot -Force | Out-Null
try {
    & dotnet publish $projectFile `
        --configuration Release `
        --runtime win-x64 `
        --self-contained true `
        --output $stagingRoot `
        -p:PublishSingleFile=true `
        -p:IncludeNativeLibrariesForSelfExtract=true `
        -p:PublishTrimmed=false `
        -p:HsShipData=false `
        -p:DebugSymbols=false `
        -p:DebugType=None

    if ($LASTEXITCODE -ne 0) {
        throw "HarmonicaScript CLI publish failed with exit code $LASTEXITCODE."
    }
    if (-not (Test-Path -LiteralPath $stagedExecutable -PathType Leaf)) {
        throw "The publish completed without producing hsc.exe."
    }
    $sourceLicense = Join-Path $sourceRoot "LICENSE"
    if (-not (Test-Path -LiteralPath $sourceLicense -PathType Leaf)) {
        throw "The HarmonicaScript source checkout is missing its MIT license file."
    }
    Copy-Item -LiteralPath $sourceLicense -Destination $stagedLicense

    New-Item -ItemType Directory -Path $resourceRoot -Force | Out-Null
    Copy-Item -LiteralPath $stagedExecutable -Destination $resourceExecutable -Force
    Copy-Item -LiteralPath $stagedLicense -Destination (Join-Path $resourceRoot "LICENSE.txt") -Force
    Write-Host "HarmonicaScript CLI is ready at $resourceExecutable"
} finally {
    if (Test-Path -LiteralPath $stagingRoot) {
        $tempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd(
            [System.IO.Path]::DirectorySeparatorChar,
            [System.IO.Path]::AltDirectorySeparatorChar
        )
        $resolvedStagingRoot = [System.IO.Path]::GetFullPath($stagingRoot)
        $allowedPrefix = "$tempRoot$([System.IO.Path]::DirectorySeparatorChar)luanzhi-hsc-"
        if (-not $resolvedStagingRoot.StartsWith($allowedPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "Refusing to remove a staging directory outside the expected temporary path."
        }

        Remove-Item -LiteralPath $resolvedStagingRoot -Recurse -Force
    }
}
