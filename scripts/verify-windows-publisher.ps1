# Read-only preflight for Windows. Does not import or trust certificates.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$ReleaseDirectory,
  [ValidatePattern('^[A-Fa-f0-9]{40}$')][string]$PublisherThumbprint
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$root=(Resolve-Path -LiteralPath $ReleaseDirectory).Path
$version=(Get-Content -LiteralPath (Join-Path $PSScriptRoot '../package.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') {throw 'Use a stable package version.'}
$name="SXCLAW-Setup-$version-x64.exe"
$installer=Join-Path $root $name
$app=Join-Path $root 'win-unpacked/SXCLAW.exe'
$feed=Join-Path $root 'latest.yml'
$check=@"
const fs = require('node:fs')
const {parse} = require('yaml')
const [file, version, name] = process.argv.slice(1)
const meta = parse(fs.readFileSync(file, 'utf8'))
const asset = meta.files?.[0]
if (meta.version !== version || meta.path !== name || meta.files?.length !== 1 ||
    asset?.url !== name || !asset.sha512 || asset.sha512 !== meta.sha512 ||
    !Number.isSafeInteger(asset.size) || asset.size <= 0) throw Error('Unexpected release metadata')
console.log(asset.size)
console.log(asset.sha512)
"@
Push-Location -LiteralPath (Join-Path $PSScriptRoot '..')
try {
  $values=@(node -e $check $feed $version $name)
  if($LASTEXITCODE -ne 0 -or $values.Length -ne 2){throw 'Cannot validate latest.yml.'}
} finally {Pop-Location}
$hash=Get-FileHash -LiteralPath $installer -Algorithm SHA512
$expected=[BitConverter]::ToString([Convert]::FromBase64String($values[1])).Replace('-','')
if($hash.Hash -ne $expected -or (Get-Item -LiteralPath $installer).Length -ne [long]$values[0]){
  throw 'Installer no longer matches latest.yml. Rebuild metadata after signing.'
}
if((Get-Item -LiteralPath $app).VersionInfo.FileVersion -ne $version){throw 'The app version differs from the installer version.'}
Write-Output "Verified $version metadata, size and SHA-512"
foreach($exe in $app,$installer){
  $sig=Get-AuthenticodeSignature -LiteralPath $exe
  if($sig.Status -ne 'Valid'){throw "Distribution blocked. $exe has signature status $($sig.Status)."}
  if(!$sig.TimeStamperCertificate){throw 'A trusted timestamp is required for stable distribution.'}
  if(!$PublisherThumbprint -or $sig.SignerCertificate.Thumbprint -ne $PublisherThumbprint){
    throw 'Select the approved publisher certificate thumbprint and verify the signer.'
  }
}
Write-Output 'Verified both signed executables and timestamp presence. Run installer and upgrade tests on these exact bytes before release.'
