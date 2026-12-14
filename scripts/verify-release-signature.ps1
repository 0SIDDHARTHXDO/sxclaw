[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$File,
  [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{40}$')][string]$Thumbprint
)
$ErrorActionPreference='Stop'
$before=(Get-FileHash -Algorithm SHA256 -LiteralPath $File).Hash
$sig=Get-AuthenticodeSignature -LiteralPath $File
if ($sig.Status -ne 'Valid' -or $sig.SignatureType -ne 'Authenticode') {
    throw "Installer signature rejected ($($sig.Status))."
}
if (!$sig.TimeStamperCertificate -or $sig.SignerCertificate.Thumbprint -ne $Thumbprint) {
    throw 'Unapproved publisher or missing timestamp.'
}
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $File).Hash -ne $before) {
    throw 'Installer changed during validation.'
}
$before.ToLowerInvariant()
