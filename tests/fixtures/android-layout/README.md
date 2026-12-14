# Project layout preview

The fixture exercises a custom Java widget, an AndroidX scrolling container, an included layout, a named theme and value resources. Use a disposable debug project with the AndroidX Core dependency. The verified build used Core KTX 1.13.1, compileSdk 35 and JDK 17.

1. Add the files under `src/main` to the test app module and assemble its debug APK. Keep the custom view class name as written in orders.xml.
2. Open the trusted project and its embedded emulator. Open orders.xml and select Layout, then Debug APK. Enter Sales as the theme. Select Render on emulator, select the APK inside the project and approve.
3. Verify a centered mint Order #42 and white Payment received on charcoal. Check zoom at 100%, return to Fit and switch back to Design.
4. Repeat after changing the receipt text and rebuilding. Closing the preview should leave the user's installed application unchanged.

The automated test in `tests/e2e/device-preview.spec.ts` uses a disposable emulator and an isolated workspace with a copy of orders.xml in res/layout and its built APK. Set SXCLAW_PHONE_PROJECT, SXCLAW_PHONE_AVD, SXCLAW_NATIVE_RENDER=1, SXCLAW_ONLY_LAYOUT=1 and SXCLAW_COMPILED_LAYOUT to the relevant local paths and name. The test supplies the APK selection and accepts only the Android layout dialog.

## Preview an edit before saving

Set SXCLAW_LAYOUT_BUFFER=1 for the Electron test. In the UI choose Editor XML + Debug APK. Change the root background to #283752, apply the property, enter Sales and render. The test checks the exact pixel color in the Android result. The APK on disk stays unchanged.

The overlay uses the XML in the current editor for this layout across all preview configurations. The APK supplies existing IDs, themes, resources, other layouts and compiled view code. Rebuild it when changing those inputs. Use Debug APK to see the resource variant Android would normally choose. The scratch app runs only on an IDE-owned emulator.

## Native dependencies

Use a fresh copy of the test project above. Run the following from the repository root on Windows, substituting local project and NDK directories.

```powershell
./tests/fixtures/android-layout/native/build.ps1 -Project $Project -Ndk $Ndk
Push-Location $Project
try { ./gradlew.bat :app:assembleDebug } finally { Pop-Location }
```

The fixture builds libprice.so and links libinvoice.so against it with the Android NDK. InvoiceView calls the native function and refuses to draw unless the subtotal is 42. Use an x86_64 emulator for this fixture.

1. Open invoice.xml in Layout and select Debug APK. Choose the Sales theme.
2. With Native libraries disabled, verify the diagnostic for a missing native library.
3. Enable Native libraries and approve the trusted debug APK. Confirm that the green band reads JNI subtotal 42. This is an isolated preview. Native code runs inside the emulator.
4. For the desktop test set SXCLAW_QA_JNI=1 alongside the compiled layout variables above. The fixture workspace needs the matching invoice.xml and its debug APK. The test checks the pixels and switches back to design.

## Repeatable device test

This standalone APK exercises InvoiceView and both linked native libraries. It uses the platform ScrollView so the probe can build without AndroidX. Keep the AndroidX preview test above for IDE coverage.

From the repository root on Windows, use JDK 17, Android SDK platform 35, Build Tools and platform-tools. Set ANDROID_HOME to the SDK directory. Set `$Ndk` to the NDK directory (tested with 28.2.13676358) and `$Gradle` to the Gradle 8.9 gradle.bat path. When the Gradle plugin is cached, add `-Offline`.

```powershell
./tests/fixtures/android-layout/native/build-probe.ps1 -Ndk $Ndk -Gradle $Gradle
```

Use the printed APK path for `$Apk` and the printed digest for `$Sha256`. Set `$AndroidSdk` to the SDK directory and `$Serial` to one authorized test serial from adb devices. The target must run Android API 26 or later on x86_64 or arm64-v8a.

```powershell
./tests/fixtures/android-layout/native/verify-device.ps1 -Serial $Serial -AndroidSdk $AndroidSdk -Apk $Apk -Sha256 $Sha256
```

For a physical test phone, explicitly add `-AllowPhysical`. Unlock it and authorize USB debugging first. The runner checks the APK hash, package and activity, refuses to replace an existing installation, runs the app and checks for a visible view with a JNI subtotal of 42. It removes the test package it installed, including on failure. An emulator pass only verifies the ABI exercised by that emulator.
