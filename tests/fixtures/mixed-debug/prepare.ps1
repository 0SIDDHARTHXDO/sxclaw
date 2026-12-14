# Dot source this script to set SXCLAW_MIXED_PROJECT in the Playwright session.
$ErrorActionPreference = 'Stop'
$finder = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$tools = & $finder -products '*' -latest -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$tools) { throw 'Install the Visual C++ tools for x64 first.' }
$vc = Join-Path $tools 'VC\Auxiliary\Build\vcvars64.bat'
$folder = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('sx-mixed-' + [guid]::NewGuid()))
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Program.cs'),(Join-Path $PSScriptRoot 'Counter.cpp'),(Join-Path $PSScriptRoot 'Interop.csproj') -Destination $folder.FullName
Push-Location -LiteralPath $folder.FullName
try {
    dotnet build Interop.csproj -c Debug --nologo
    if ($LASTEXITCODE) { throw 'Managed fixture build failed.' }
    & $env:ComSpec /d /c "call ""$vc"" && cl /nologo /LD /Od /Zi Counter.cpp /link /DEBUG /OUT:bin\Debug\net10.0\Counter.dll"
    if ($LASTEXITCODE) { throw 'Native fixture build failed.' }
    $env:SXCLAW_MIXED_PROJECT = $folder.FullName
} finally {
    Pop-Location
}
