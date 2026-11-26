[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$MidiPath
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$enginePath = Join-Path $repoRoot "src-tauri\resources\harmonica\hsc.exe"
$midiFile = (Resolve-Path -LiteralPath $MidiPath).Path
$tempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd(
    [System.IO.Path]::DirectorySeparatorChar,
    [System.IO.Path]::AltDirectorySeparatorChar
)
$testDirectory = Join-Path $tempRoot "luanzhi-hsc-smoke-$([Guid]::NewGuid().ToString('N'))"

if (-not (Test-Path -LiteralPath $enginePath -PathType Leaf)) {
    throw "HarmonicaScript engine is missing. Build it with scripts/build-harmonica-engine.ps1 first."
}

New-Item -ItemType Directory -Path $testDirectory -Force | Out-Null
try {
    $reportText = & $enginePath convert $midiFile --json --speed 1.0
    if ($LASTEXITCODE -ne 0) {
        throw "HarmonicaScript conversion failed with exit code $LASTEXITCODE."
    }
    $report = ($reportText -join "`n") | ConvertFrom-Json
    if ([string]::IsNullOrWhiteSpace($report.title) -or $report.audibleNotes -lt 1) {
        throw "HarmonicaScript returned an incomplete conversion report."
    }

    $notationPath = Join-Path $testDirectory "preview.hsq"
    & $enginePath export $midiFile --target jianpu-hsq --out $notationPath --speed 1.0
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $notationPath -PathType Leaf)) {
        throw "HarmonicaScript jianpu export failed."
    }

    $audioPath = Join-Path $testDirectory "preview.wav"
    & $enginePath audition $midiFile --out $audioPath --speed 1.0
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $audioPath -PathType Leaf)) {
        throw "HarmonicaScript audition rendering failed."
    }

    $audioStream = [System.IO.File]::OpenRead($audioPath)
    try {
        $header = New-Object byte[] 4
        [void]$audioStream.Read($header, 0, $header.Length)
        if ([System.Text.Encoding]::ASCII.GetString($header) -ne "RIFF") {
            throw "HarmonicaScript output is not a valid WAV file."
        }
    } finally {
        $audioStream.Dispose()
    }

    [pscustomobject]@{
        Title         = $report.title
        Grade         = $report.grade
        Playability   = $report.playability
        SourceNotes   = $report.sourceNotes
        AudibleNotes  = $report.audibleNotes
        NotationBytes = (Get-Item -LiteralPath $notationPath).Length
        WavBytes      = (Get-Item -LiteralPath $audioPath).Length
    }
} finally {
    if (Test-Path -LiteralPath $testDirectory) {
        $resolvedTestDirectory = (Resolve-Path -LiteralPath $testDirectory).Path
        $allowedPrefix = "$tempRoot$([System.IO.Path]::DirectorySeparatorChar)luanzhi-hsc-smoke-"
        if (-not $resolvedTestDirectory.StartsWith($allowedPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "Refusing to remove a smoke-test directory outside the expected temporary path."
        }

        Remove-Item -LiteralPath $resolvedTestDirectory -Recurse -Force
    }
}
