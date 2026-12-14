param(
  [Parameter(Mandatory)][string]$Ndk,
  [Parameter(Mandatory)][string]$Gradle,
  [switch]$Offline
)
$ErrorActionPreference='Stop'
$project=Join-Path ([IO.Path]::GetTempPath()) ("sx-invoice-"+[Guid]::NewGuid())
$main=Join-Path $project 'app/src/main'
New-Item -ItemType Directory -Path $main -Force | Out-Null
Copy-Item "$PSScriptRoot/../src/main/*" -Destination $main -Recurse
Copy-Item "$PSScriptRoot/ProbeActivity.java" "$main/java/com/sxclaw/sample/"
& "$PSScriptRoot/build.ps1" -Project $project -Ndk $Ndk -Arm64
# The device probe only needs platform widgets. The full IDE layout test
# separately verifies AndroidX. Keep this APK independent of AndroidX caches.
$invoice=Join-Path $main 'res/layout/invoice.xml'
$xml=(Get-Content -LiteralPath $invoice -Raw).Replace('androidx.core.widget.NestedScrollView','ScrollView')
[IO.File]::WriteAllText($invoice,$xml,[Text.UTF8Encoding]::new($false))
Remove-Item -LiteralPath (Join-Path $main 'res/layout/orders.xml')
function Write-ProbeFile([string]$File,[string]$Content) {
  [IO.File]::WriteAllText((Join-Path $project $File),$Content,[Text.UTF8Encoding]::new($false))
}
Write-ProbeFile 'settings.gradle.kts' @'
pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = "SXCLAWInvoice"
include(":app")
'@
Write-ProbeFile 'gradle.properties' 'android.useAndroidX=true'
Write-ProbeFile 'app/build.gradle.kts' @'
plugins { id("com.android.application") version "8.7.3" }
android {
    namespace = "com.sxclaw.sample"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.sxclaw.qa.invoice"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
        ndk { abiFilters += listOf("arm64-v8a","x86_64") }
    }
}
'@
Write-ProbeFile 'app/src/main/AndroidManifest.xml' @'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:allowBackup="false" android:label="SXCLAW Invoice Test" android:theme="@style/Sales">
    <activity android:name="com.sxclaw.sample.ProbeActivity" android:exported="true">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
  </application>
</manifest>
'@
$options=@('--max-workers','2','--no-daemon','-p',$project,':app:assembleDebug')
if($Offline){$options+='--offline'}
& $Gradle @options
if ($LASTEXITCODE) { throw "Gradle build failed in $project" }
$apk=Join-Path $project 'app/build/outputs/apk/debug/app-debug.apk'
Write-Output "APK $apk"
Write-Output ("SHA256 "+(Get-FileHash -LiteralPath $apk).Hash)
