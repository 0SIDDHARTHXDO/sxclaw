# From the repo root, after fetching the same archives as real-extensions.spec.ts.
$ErrorActionPreference = 'Stop'
$code = (Resolve-Path $env:ASTRA_CODE_PATH).Path
$cli = Join-Path (Split-Path $code) 'bin/code.cmd'
$base = (New-Item -ItemType Directory -Force -Path '.local/astra-phase1').FullName
$case = Join-Path $base ('cli-' + [guid]::NewGuid())
$profile = Join-Path $case 'user'
$extensions = Join-Path $case 'extensions'
$workspace = (New-Item -ItemType Directory -Path (Join-Path $case 'project') -Force).FullName
$archives = (Resolve-Path .local/rc81-real-extensions).Path
$inventory = Get-Content (Join-Path $archives 'inventory.json') -Raw | ConvertFrom-Json
if ($inventory.Count -ne 8) { throw 'Expected eight VSIX archives' }
$flags = @("--user-data-dir=$profile","--extensions-dir=$extensions")
$install = @('--do-not-include-pack-dependencies')
foreach ($item in $inventory) {
    if ($item.filename -notmatch '^[a-zA-Z0-9._-]+\.vsix$') { throw 'Invalid archive name' }
    $file = Join-Path $archives $item.filename
    if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $item.sha256) { throw "Archive changed $file" }
    $install += @('--install-extension',$file)
}
& $cli @flags @install
if ($LASTEXITCODE) { throw 'VSIX installation failed' }
$installed = & $cli @flags --list-extensions --show-versions
foreach ($item in $inventory) {
    $expected = "$($item.id)@$($item.version)"
    if ($installed -notcontains $expected) { throw "Missing $expected" }
}
$report = Join-Path $case 'result.json'
$driver = (Resolve-Path scripts/astra-bench/vscode).Path
$previous = @{}
foreach ($name in 'ASTRA_MEASURE_ROOT','ASTRA_MEASURE_JSON','ASTRA_CONTRIBUTIONS') {
    $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
$env:ASTRA_MEASURE_ROOT = $workspace
$env:ASTRA_MEASURE_JSON = $report
$env:ASTRA_CONTRIBUTIONS = '1'
try {
    & $code @flags --new-window --skip-welcome --skip-release-notes --disable-workspace-trust --disable-extension ms-python.python --disable-extension formulahendry.code-runner "--extensionDevelopmentPath=$driver" $workspace
    for ($i = 0; $i -lt 300 -and !(Test-Path $report); $i++) { Start-Sleep -Milliseconds 250 }
    $result = Get-Content $report -Raw | ConvertFrom-Json
    if ($result.error) { throw $result.error }
    if ($result.themes.Count -ne 4 -or $result.snippets.Count -ne 2) { throw 'Incomplete report' }
    Get-Content $report
} finally {
    foreach ($name in $previous.Keys) {
        [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process')
    }
}
