param([Parameter(Mandatory)][string]$Project,[Parameter(Mandatory)][string]$Ndk,[switch]$Arm64)
$ErrorActionPreference='Stop'
$main=Join-Path $Project 'app/src/main'
if (!(Test-Path "$main/res/layout/orders.xml")) {throw 'Use a disposable copy of the orders fixture.'}
$targets=@{'x86_64'='x86_64-linux-android26'}
if ($Arm64) { $targets['arm64-v8a']='aarch64-linux-android26' }
foreach ($abi in $targets.Keys) {
  $libs=Join-Path $main "jniLibs/$abi"
  New-Item -ItemType Directory -Path $libs -Force | Out-Null
  $cc=Join-Path $Ndk 'toolchains/llvm/prebuilt/windows-x86_64/bin/clang.exe'
  & $cc "--target=$($targets[$abi])" -shared -fPIC '-Wl,-soname,libprice.so' "$PSScriptRoot/price.c" -o "$libs/libprice.so"
  if ($LASTEXITCODE) {throw 'Price build failed'}
  & $cc "--target=$($targets[$abi])" -shared -fPIC '-Wl,-soname,libinvoice.so' "$PSScriptRoot/invoice.c" "-L$libs" -lprice -o "$libs/libinvoice.so"
  if ($LASTEXITCODE) {throw 'Invoice build failed'}
}
Copy-Item "$PSScriptRoot/InvoiceView.java" "$main/java/com/sxclaw/sample/"
$orders=Get-Content "$main/res/layout/orders.xml" -Raw
$orders.Replace('<include layout="@layout/price"/>','<com.sxclaw.sample.InvoiceView android:layout_width="match_parent" android:layout_height="wrap_content"/>')|Set-Content "$main/res/layout/invoice.xml" -Encoding utf8
