# Only for the dedicated SXCLAW JNI test APK, on an explicitly selected test device.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Serial,
  [Parameter(Mandatory)][string]$Apk,
  [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$Sha256,
  [Parameter(Mandatory)][string]$AndroidSdk,
  [switch]$AllowPhysical
)
$ErrorActionPreference='Stop'
$package='com.sxclaw.qa.invoice'
$adb=Join-Path $AndroidSdk 'platform-tools/adb.exe'
if ($Serial -notmatch '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,96}$') { throw 'Select one ADB serial.' }
if ($Serial -notmatch '^emulator-\d+$' -and !$AllowPhysical) { throw 'Use -AllowPhysical only for an authorized test phone.' }
$path=(Resolve-Path -LiteralPath $Apk).Path
if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $Sha256) { throw 'Unexpected test APK hash.' }
$aapt=Get-ChildItem (Join-Path $AndroidSdk 'build-tools') -Recurse -File -Filter aapt.exe |
  Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
if (!$aapt) { throw 'Install Android SDK Build Tools.' }
$meta=(& $aapt dump badging $path) -join "\n"
if ($LASTEXITCODE -or !$meta.Contains("package: name='$package'") -or
    !$meta.Contains("launchable-activity: name='com.sxclaw.sample.ProbeActivity'") -or
    !$meta.Contains('application-debuggable')) { throw 'Expected the dedicated debug probe package.' }
if ((& $adb -s $Serial get-state) -ne 'device' -or $LASTEXITCODE) { throw 'Authorize and unlock the test device.' }
$abi=(& $adb -s $Serial shell getprop ro.product.cpu.abi).Trim()
$api=[int](& $adb -s $Serial shell getprop ro.build.version.sdk)
if ($api -lt 26 -or $abi -notin @('x86_64','arm64-v8a')) { throw "Requires Android API 26+ and x86_64 or arm64-v8a. Found $api $abi." }
$existing=(& $adb -s $Serial shell pm list packages -u $package) -join ' '
if ($LASTEXITCODE -or $existing.Trim()) { throw 'Cannot verify a clean device or an existing probe is installed. No changes made.' }
$installed=$false
try {
  $result=(& $adb -s $Serial install --no-incremental -R $path) -join ' '
  if ($LASTEXITCODE -or $result -notmatch 'Success') { throw "Probe install failed. $result" }
  $installed=$true
  $launch=(& $adb -s $Serial shell am start -W -n "$package/com.sxclaw.sample.ProbeActivity") -join ' '
  if ($LASTEXITCODE -or $launch -notmatch 'Status: ok') { throw "Activity launch failed. $launch" }
  for ($i=0; $i -lt 25; $i++) {
    Start-Sleep -Milliseconds 400
    $readback=(& $adb -s $Serial shell run-as $package cat files/verified.txt) -join ' '
    if (!$LASTEXITCODE -and $readback -match '^42 (x86_64|amd64|aarch64|arm64)$') {
      Write-Output "PASS | Android API $api | $abi | InvoiceView visible | JNI $readback"
      return
    }
  }
  throw 'The activity did not confirm a visible invoice with subtotal 42.'
} finally {
  if ($installed) {
    $removed=(& $adb -s $Serial uninstall $package) -join ' '
    if ($LASTEXITCODE -or $removed -notmatch 'Success') { throw "Unable to remove $package. Inspect the test device." }
    Write-Output 'PASS | Removed the test APK.'
  }
}
