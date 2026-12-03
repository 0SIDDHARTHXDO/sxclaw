$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath 'D:/NEWAP'
$env:PATH = 'C:\Users\SIDHU\.sxclaw-build-node;' + $env:PATH
$env:SXCLAW_PACKAGED_EXECUTABLE = 'D:/NEWAP/release/manual-engineering-rc48/win-unpacked/SXCLAW.exe'
$env:SXCLAW_PACKAGED_REPORT = 'D:/NEWAP/docs/implementation/session-quality/rc48-acceptance.json'
$env:SXCLAW_PACKAGED_RESULTS = 'D:/NEWAP/docs/implementation/session-quality/rc48-acceptance-results'
$env:SXCLAW_E2E_LSP_FIXTURE = 'D:/NEWAP/.local/language-acceptance'
& 'C:/Users/SIDHU/.sxclaw-build-node/node.exe' node_modules/playwright/cli.js test --config playwright.packaged.config.ts *> docs/implementation/session-quality/rc48-acceptance.log
$acceptanceExit = $LASTEXITCODE
Set-Content -LiteralPath 'D:/NEWAP/docs/implementation/session-quality/rc48-acceptance.exit' -Value $acceptanceExit
exit $acceptanceExit
