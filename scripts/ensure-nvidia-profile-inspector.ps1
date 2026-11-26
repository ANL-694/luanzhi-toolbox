param(
    [string]$DestinationRoot = (Join-Path $PSScriptRoot "..")
)

$ErrorActionPreference = "Stop"

$version = "3.0.2.3"
$releaseUrl = "https://github.com/Orbmu2k/nvidiaProfileInspector/releases/download/v$version/nvidiaProfileInspector.zip"
$expectedHashes = @{
    "nvidiaProfileInspector.exe" = "355E491AA6C9956BED62204533E6B2FD750D4283D118713826F724EA6BC5CD9D"
    "nvidiaProfileInspector.exe.config" = "051099983B896673909E01A1F631B6652ABB88DA95C9F06F3EFEF4BE033091FA"
    "Reference.xml" = "0EA7B055AEE5C543047243D2DD7ABDD1B8C6D96F5D2B7BB5FE17BE8130E005EF"
}

$destinationRoot = [System.IO.Path]::GetFullPath($DestinationRoot)
if (-not (Test-Path -LiteralPath $destinationRoot -PathType Container)) {
    New-Item -ItemType Directory -Path $destinationRoot -Force | Out-Null
}

$missing = @()
foreach ($name in $expectedHashes.Keys) {
    $destination = Join-Path $destinationRoot $name
    if (Test-Path -LiteralPath $destination -PathType Leaf) {
        $actualHash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
        if ($actualHash -ne $expectedHashes[$name]) {
            throw "Existing $name does not match the pinned upstream release; it was left unchanged."
        }
    } else {
        $missing += $name
    }
}

if ($missing.Count -eq 0) {
    Write-Host "NVIDIA Profile Inspector v$version resources already match the verified release."
    return
}

$tempRoot = [System.IO.Path]::GetFullPath($env:TEMP)
$stage = Join-Path $tempRoot ("luanzhi-npi-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $stage | Out-Null

try {
    $archivePath = Join-Path $stage "release.zip"
    $extractPath = Join-Path $stage "extracted"
    Invoke-WebRequest -Uri $releaseUrl -OutFile $archivePath -Headers @{
        "User-Agent" = "LuanzhiToolbox-build"
    }
    Expand-Archive -LiteralPath $archivePath -DestinationPath $extractPath

    foreach ($name in $expectedHashes.Keys) {
        $source = Join-Path $extractPath $name
        if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
            throw "The pinned upstream archive is missing $name."
        }

        $actualHash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
        if ($actualHash -ne $expectedHashes[$name]) {
            throw "The pinned upstream archive failed SHA-256 verification for $name."
        }
    }

    foreach ($name in $missing) {
        Copy-Item -LiteralPath (Join-Path $extractPath $name) `
            -Destination (Join-Path $destinationRoot $name)
    }

    Write-Host "Restored and verified NVIDIA Profile Inspector v$version resources."
} finally {
    if (Test-Path -LiteralPath $stage -PathType Container) {
        $resolvedTempRoot = (Resolve-Path -LiteralPath $tempRoot).Path.TrimEnd("\") + "\"
        $resolvedStage = (Resolve-Path -LiteralPath $stage).Path
        if (-not $resolvedStage.StartsWith($resolvedTempRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "Temporary cleanup path is outside the expected temp directory."
        }
        Remove-Item -LiteralPath $resolvedStage -Recurse -Force
    }
}
