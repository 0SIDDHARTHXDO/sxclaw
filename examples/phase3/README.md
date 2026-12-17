# SXCLAW Android preview labs

Use JDK 17, Android SDK 35 and Gradle 8.9. The samples include the app
sources and Gradle configuration. The Gradle distribution, wrapper binaries,
local SDK paths and device state are excluded. Generate an 8.9 wrapper
using your trusted Gradle installation or use the reviewed wrapper setup
in SXCLAW. Open each folder separately. Allow package restore on the first
build. The test machine already had dependencies cached.

## OrderCounter

1. Build the debug APK with the app module's assembleDebug task. Install
   it on a disposable API 35 emulator. Choose the running device in Android.
2. Under Device preview, enter com.sxclaw.sample as the debug ID. Launch
   the installed app and check its XML activity.
3. Enter com.sxclaw.sample.OrderKt.OrderCounter as the Compose function.
   Run it. Under Compare screen captures, pin the frame showing Orders 0.
4. Tap the counter. Once Orders 1 is visible, compare the current frame.
   The changed region should include the digit. The status bar and other
   changing pixels can also contribute. Closing the comparison clears it.
5. Launch the installed app again. Check the main XML activity returns.

## Receipt

Render previews from the Android panel. The screenshot test compares the
receipt with its saved baseline. Choose Pixel difference to see changes
in pink. Channel tolerance is an absolute difference from 0 through 255.
The comparison reads decoded pixels locally and leaves the baseline alone.
The viewer uses the maximum difference across alpha and premultiplied RGB
channels. Bounds are inclusive coordinates with the origin at top left.
The comparison tool accepts equal-sized images up to 4,194,304 pixels,
with neither side over 8,192 pixels. Reference PNGs may vary across hosts.

The custom AndroidX and native invoice view exercise lives under
tests/fixtures/android-layout in the repository.

## Inspect a debug screen

In Android, select an online emulator. Expand **Interactive preview**, enter the debug application ID and launch the installed build. Use **Inspect layout** while the app is visible. The layout inspector pauses automatic capture. Selecting a region in the snapshot selects the corresponding Android accessibility node without forwarding the tap. Search by resource ID, visible text or class. The warning filter highlights enabled clickable controls with no detected label or visible bounds smaller than 48 dp.

The snapshot and tree are read separately. Keep the screen still. Android can merge Compose semantics or hide custom drawing, so the accessibility tree may have fewer nodes than the source. Password and editable text values are omitted from the node list. A screenshot can still contain visible personal information. Use test data. Press Escape or Exit for a new preview frame. A new inspection is required after a change.

## Compare two emulators

1. Install the same debug app on two authorized Android emulators and launch it on both. In Android, select the first device. Select the second under **Compare with another device**.
2. Under **Interactive preview** enter the application ID. **Compare app performance** reads CPU, process memory, frame counts and p95 timing for the main process on each emulator. With one emulator, use **Measure app performance**. Measure again after repeating the same action on each device. A dash indicates an unavailable metric. These short samples do not measure battery consumption.
3. To run tests, install the matching test APK on each emulator. Open **Test on both emulators**. Supply a class or class#method, or leave it empty. Choose **Review and run tests**. Review the package, devices and installed runners in the confirmation. Only approve code you trust. App data and network access may be affected. If only one device qualifies, the dialog lists only that device.
4. Expand each result to review its runner, elapsed time and outcome. Offline or missing runners have their own diagnostic. Switching devices or changing the application ID clears the displayed results. Closing the panel does not terminate an already dispatched Android test.

## Power Lab

1. Open PowerLab and build the debug APK. This sample needs no runtime permissions. Start it on a disposable API 35 emulator. Select the device and enter com.sxclaw.qa.powerlab under **Interactive preview**. On an authorized physical device, open the app manually and use **Device performance**. The desktop app asks for approval before each physical sample.
2. Choose **Measure app performance**. Scroll to **Battery usage**. Check the device is running on battery. Android can delay or omit estimates, especially while connected to power. Device charge and app usage are separate measurements.
3. Select **Set baseline**, close the dialog and tap the sample's button once. It processes a 16 MiB buffer for up to 30 seconds while in the foreground. After about ten seconds, sample again. Compare CPU, memory and the app estimate over the discharge interval. An unavailable estimate is shown as a dash. A rounded zero is not proof of zero consumption.
4. Choose **Clear baseline** to finish. A device change or package change discards the baseline. A reset of Android's accounting window requires setting a new baseline. No system battery history is reset. The simulated emulator estimate is useful for checking collection and presentation only.

## Run tests on the emulator

After installing the matching app and test APKs, select the device and use
**Test on device**. Leave **Test class** blank for automatic discovery. With
the legacy android.test.InstrumentationTestRunner, SXCLAW checks the installed
test APK for supported JUnit 3 test classes after approval. The result lists
the automatically selected classes. This avoids a full scan of the target
app on the emulator's main thread. Only tests in the test APK are selected.

A named class takes priority. Modern runners keep their own discovery.
If the class list cannot be resolved, the legacy runner performs discovery.
This includes split packages, unsupported DEX versions and files exceeding
the size limits of 24 MiB on disk or 32 MiB of DEX data. Enter the exact
fully qualified class for custom suites or if legacy discovery stalls.

## Performance trends

In Android, launch an installed debug app, open **Interactive preview**, enter its application ID and select **Measure app performance**. Measure a second time after a repeatable interaction. On a virtual device you can also use **Record 6 samples** for a short series. **Stop sampling** lets the in-flight measurement finish and skips the remaining requests. Closing the dialog discards its pending response. Physical devices keep individual approvals.

Each device retains up to 24 readings in memory. **Clear history** clears the performance series. The battery baseline has its own control. A failed probe, a changed package or device, a different process ID, a detected UID change or a non-increasing clock starts a fresh series. Comparing two emulators keeps independent timelines, even if one app is missing.

The bars represent memory PSS at successive samples. CPU change is measured in percentage points. Frame counts in the trend summary are derived from consecutive cumulative counters, excluding frames from before the observation window. A reset or missing counter prevents an interval estimate. Changes in estimated battery usage on an emulator are only a test of data collection.

Review hints appear for an 8 MiB PSS rise, sustained growth of at least 4 MiB across the last four consecutive readings, a 25 percentage point CPU rise or at least 10% janky frames among 20 or more new frames. Repeat with a stable workload and compare at idle. Memory growth alone cannot establish a leak.

For Android Build Tools, a single supported literal declaration directly in the module's android block is checked against the selected SDK. Review the exact missing package under **Review SDK repair** where available. Dynamic, conflicting or unsupported declarations require review. No version is silently rewritten.
