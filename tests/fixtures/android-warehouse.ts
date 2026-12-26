import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// Both runners need unused output directories to exercise artifact freshness checks.
export function createAndroidWarehouse(defect = false): string {
  const root = mkdtempSync(join(tmpdir(), 'SX Warehouse '))
  console.log('Android test workspace', root)
  const file = (name: string, text: string) => {
    const path = join(root, name)
    mkdirSync(dirname(path), {recursive:true})
    writeFileSync(path, text)
  }
  file('settings.gradle.kts', `pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = "Warehouse"
include(":app")`)
  file('gradle.properties', 'org.gradle.workers.max=3\norg.gradle.jvmargs=-Xmx1800m -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\n')
  file('gradle/wrapper/gradle-wrapper.properties', `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https://downloads.gradle.org/distributions/gradle-8.9-bin.zip
distributionSha256Sum=d725d707bfabd4dfdc958c624003b3c80accc03f7037b5122c4b1d0ef15cecab
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists`)
  file('build.gradle.kts', `plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.20" apply false
  }`)
  file('app/build.gradle.kts', `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
  }
  android {
    namespace = "org.sxclaw.warehouse"
    compileSdk = 35
    defaultConfig {
      applicationId = "org.sxclaw.warehouse"
      minSdk = 24
      targetSdk = 35
      versionCode = 1
      versionName = "1.0"
    }
    flavorDimensions += listOf("tier", "region")
    productFlavors {
      create("east") { dimension = "region"; applicationIdSuffix = ".east" }
      create("west") { dimension = "region"; applicationIdSuffix = ".west" }
      create("free") { dimension = "tier"; applicationIdSuffix = ".free" }
      create("pro") { dimension = "tier"; applicationIdSuffix = ".pro" }
    }
    compileOptions {
      sourceCompatibility = JavaVersion.VERSION_17
      targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
  }`)
  file('app/src/main/AndroidManifest.xml', `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:label="Warehouse"><activity android:name=".MainActivity" android:exported="true">
      <intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>
    </activity></application></manifest>`)
  file('app/src/main/java/org/sxclaw/warehouse/Inventory.java', 'package org.sxclaw.warehouse; public class Inventory { public static int units(int boxes) { return boxes * 24; } }')
  file('app/src/main/java/org/sxclaw/warehouse/MainActivity.kt', `package org.sxclaw.warehouse
class MainActivity : android.app.Activity() {
    override fun onCreate(state: android.os.Bundle?) {
        super.onCreate(state)
        // Keep the output clear of the action and status bars on API 35.
        setContentView(android.widget.TextView(this).apply {
            gravity = android.view.Gravity.CENTER
            textSize = 24f
            text = "Inventory: " + Inventory.units(42)
        })
    }
}`)
  if (defect) {
    file('app/src/main/java/org/sxclaw/warehouse/MainActivity.kt', `package org.sxclaw.warehouse
class MainActivity : android.app.Activity() {
    override fun onCreate(state: android.os.Bundle?) {
        super.onCreate(state)
        setContentView(R.layout.audit)
    }
}`)
    file('app/src/main/res/layout/audit.xml', `<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
      android:layout_width="match_parent" android:layout_height="match_parent" android:orientation="vertical" android:gravity="center">
      <TextView android:layout_width="wrap_content" android:layout_height="wrap_content" android:text="Warehouse" />
      <ImageButton android:id="@+id/too_small" android:layout_width="24dp" android:layout_height="24dp"
        android:src="@android:drawable/ic_input_add" android:clickable="true" />
    </LinearLayout>`)
  }
  return root
}
