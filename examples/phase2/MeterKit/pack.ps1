# Build a local SXCLAW toolbox import fixture. No Visual Studio installation required.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$target = Join-Path $PSScriptRoot 'MeterKit.vsix'
if (Test-Path -LiteralPath $target) { throw 'MeterKit.vsix exists. Rename it before building another copy.' }
dotnet build (Join-Path $PSScriptRoot 'MeterKit.csproj') -c Debug --nologo
if ($LASTEXITCODE) { throw 'MeterKit build failed.' }
$dll = Get-Item -LiteralPath (Join-Path $PSScriptRoot 'bin\Debug\net10.0-windows\MeterKit.dll')
$manifest = Get-Item -LiteralPath (Join-Path $PSScriptRoot 'extension.vsixmanifest')
$archive = [System.IO.Compression.ZipFile]::Open($target, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $manifest.FullName, 'extension.vsixmanifest')
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $dll.FullName, 'lib/MeterKit.dll')
} finally {
    $archive.Dispose()
}
Get-FileHash -LiteralPath $target -Algorithm SHA256
