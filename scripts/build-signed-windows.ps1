# Run on the release machine with the approved code signing certificate in the Windows store.
# Only creates local artifacts. No automatic deployment or private key export.
[CmdletBinding()]
param([ValidatePattern('^[A-Fa-f0-9]{40}$')][string]$PublisherThumbprint)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if(!$PublisherThumbprint){throw 'A publisher thumbprint is required. No setup files created.'}
$certs=@(Get-ChildItem Cert:\CurrentUser\My,Cert:\LocalMachine\My -CodeSigningCert | Where-Object {
    $_.Thumbprint -eq $PublisherThumbprint -and $_.HasPrivateKey -and
    $_.NotBefore -le (Get-Date) -and $_.NotAfter -gt (Get-Date)
})
if($certs.Length -ne 1){throw 'An unambiguous, current publisher identity with signing access is required. No setup files created.'}
$cert=$certs[0]
$publisher=$cert.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false)
if(!$publisher -or !$cert.Verify()){throw 'Publisher trust could not be verified.'}
if($env:CSC_LINK -or $env:WIN_CSC_LINK -or $env:CSC_IDENTITY_AUTO_DISCOVERY -eq 'false'){
    throw 'Use a clean Windows signing environment with only the approved certificate store selection.'
}
Push-Location -LiteralPath (Join-Path $PSScriptRoot '..')
try {
    $version=(Get-Content package.json -Raw|ConvertFrom-Json).version
    if($version -notmatch '^\d+\.\d+\.\d+$'){throw 'A stable version is required.'}
    $dest="release/signed-$version"
    if(Test-Path -LiteralPath $dest){throw 'Keep previous artifacts. Choose a new release version.'}
    npm.cmd audit --omit=dev --audit-level=high
    if($LASTEXITCODE){throw 'Production audit failed.'}
    npm.cmd run build
    if($LASTEXITCODE){throw 'Production build failed.'}
    node scripts/prepare-electron-package-runtime.mjs
    if($LASTEXITCODE){throw 'Runtime preparation failed.'}
    $options=@('--config','electron-builder.rc.yml','--win','nsis','--x64','--publish','never',
        "-c.directories.output=$dest","-c.extraMetadata.version=$version",
        '-c.forceCodeSigning=true','-c.win.signExecutable=true',
        "-c.win.signtoolOptions.certificateSha1=$PublisherThumbprint",
        "-c.win.signtoolOptions.publisherName=$publisher")
    node node_modules/electron-builder/cli.js @options
    if($LASTEXITCODE){throw 'Signed packaging failed. Do not distribute the output.'}
    & "$PSScriptRoot/verify-windows-publisher.ps1" -ReleaseDirectory $dest -PublisherThumbprint $PublisherThumbprint
} finally {Pop-Location}
