plugins {
    id("org.jetbrains.kotlin.plugin.compose") version "2.1.21"
    id("com.android.compose.screenshot") version "0.0.1-alpha16"
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    buildFeatures { compose = true }
    experimentalProperties["android.experimental.enableScreenshotTest"] = true
    namespace = "com.sxclaw.sample"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.sxclaw.sample"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.compose.foundation:foundation:1.7.6")
    implementation("androidx.compose.ui:ui-tooling-preview:1.7.6")
    screenshotTestImplementation("com.android.tools.screenshot:screenshot-validation-api:0.0.1-alpha16")
    screenshotTestImplementation("androidx.compose.ui:ui-tooling:1.7.6")
    debugImplementation("androidx.compose.ui:ui-tooling:1.7.6")
    implementation("androidx.core:core-ktx:1.13.1")
}
