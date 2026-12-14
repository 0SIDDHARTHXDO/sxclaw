import { randomBytes } from 'node:crypto'
import { packageSource } from './android-layout-package'
import { copyFile, lstat, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { AndroidToolError, spawnTool, spawnToolBinary } from './android-process'
import { readJdkRelease } from './android-toolchain'

// A private, one-shot Activity. Draw only our own view tree. Never take a
// screenshot of whatever else happens to be foreground on the user's phone.
const activity = String.raw`
package com.sxclaw.preview;
import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Bundle;
import android.view.View;
import java.io.FileOutputStream;
public final class PreviewActivity extends Activity {
  @Override protected void attachBaseContext(android.content.Context base) {
    super.attachBaseContext(base);
    android.content.res.Configuration config = new android.content.res.Configuration();
    config.uiMode = android.content.res.Configuration.UI_MODE_NIGHT_$night;
    applyOverrideConfiguration(config);
  }
  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    try {
      String owner = "$owner";
      if (owner.isEmpty()) owner = getPackageName();
      String style = "$style";
      if (!style.isEmpty()) {
        int theme = getResources().getIdentifier(style,"style",owner);
        if (theme == 0) throw new IllegalArgumentException("Unknown theme");
        setTheme(theme);
      }
      int layout = getResources().getIdentifier("$layout", "layout", owner);
      if (layout == 0) throw new IllegalArgumentException("Unknown layout");
      setContentView(layout);
      View root = getWindow().getDecorView();
      root.postDelayed(() -> {
        if (isFinishing() || isDestroyed()) return;
        try {
          int w = root.getWidth(), h = root.getHeight();
          if (w <= 0 || h <= 0 || (long)w * h > 12000000) throw new IllegalStateException();
          Bitmap image = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
          root.draw(new Canvas(image));
          try (FileOutputStream stream = openFileOutput("layout.tmp", MODE_PRIVATE)) {
            image.compress(Bitmap.CompressFormat.PNG, 100, stream);
          }
          getFileStreamPath("layout.tmp").renameTo(getFileStreamPath("layout.png"));
          finish();
        } catch (Exception error) { failed(0); }
      }, 350);
    } catch (RuntimeException | LinkageError error) {
      Throwable cause = error;
      for (int i=0; i<12 && cause.getCause()!=null; i++) cause=cause.getCause();
      failed(cause instanceof LinkageError ? 1 : 0);
    }
  }
  private void failed(int code) {
    try (FileOutputStream out = openFileOutput("layout.png", MODE_PRIVATE)) {
      out.write(code);
    } catch (Exception ignored) {}
    finish();
  }
}
`

function problem(message: string): never {
  throw new AndroidToolError('E-ANDROID-LAYOUT', message)
}

async function newest(root: string, pattern: RegExp) {
  const names = (await readdir(root, { withFileTypes: true }).catch(() => []))
    .filter(entry => entry.isDirectory() && pattern.test(entry.name))
    .map(entry => entry.name).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  if (!names[0]) problem('Install a stable Android SDK Platform and Build Tools 34 or newer in Android setup.')
  return join(root, names[0])
}

async function tool(path: string) {
  const native = await realpath(path).catch(() => '')
  if (native !== resolve(path) || !(await lstat(path)).isFile()) {
    problem('Missing or redirected Android build tool. Check the SDK and JDK installation for ' + path)
  }
  return native
}

interface RenderInput {
  xml: string
  serial: string
  wide: boolean
  night: boolean
  compiled?: {layout:string;theme:string;native?:boolean | undefined;useBuffer?:boolean | undefined} | undefined
}

export async function renderNativeLayout(input: RenderInput, adb: string, env: NodeJS.ProcessEnv, verify: () => void, projectApk?: string) {
  verify()
  if (!/^emulator-[0-9]+$/u.test(input.serial) || !input.xml.trim() || input.xml.length > 300000 ||
    /<!DOCTYPE|<!ENTITY|<\s*(?:fragment|WebView|android\.webkit\.WebView)\b|android:onClick\s*=/iu.test(input.xml) ||
    (!input.compiled && /<\s*include\b/iu.test(input.xml))) {
    problem('Use a standalone XML layout with platform views, without includes, web content, fragments or event handlers.')
  }
  if (input.compiled && (!projectApk || !/^[a-z][a-z0-9_]{0,99}$/u.test(input.compiled.layout) ||
    !/^[a-zA-Z0-9_.]{0,128}$/u.test(input.compiled.theme))) problem('Choose a debug APK and a valid layout resource name.')
  const jdk = readJdkRelease(env.JAVA_HOME ?? '')
  if (!jdk || jdk.major < 17) problem('Select JDK 17 or later for Android and restart the virtual phone.')
  const sdk = dirname(dirname(adb))
  const build = await newest(join(sdk, 'build-tools'), /^(?:3[4-9]|[4-9]\d)\.\d+\.\d+$/u)
  const platform = await newest(join(sdk, 'platforms'), /^android-(?:3[4-9]|[4-9]\d)$/u)
  const suffix = process.platform === 'win32' ? '.exe' : ''
  const aapt = await tool(join(build, 'aapt2' + suffix))
  const align = await tool(join(build, 'zipalign' + suffix))
  const android = await tool(join(platform, 'android.jar'))
  const d8 = await tool(join(build, 'lib', 'd8.jar'))
  const signer = await tool(join(build, 'lib', 'apksigner.jar'))
  const jar = await tool(join(jdk.home, 'bin', 'jar' + suffix))
  const keytool = await tool(join(jdk.home, 'bin', 'keytool' + suffix))
  const clean: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(env)) {
    if (/^(?:systemroot|windir|temp|tmp|home|userprofile|localappdata|appdata|android_home|android_sdk_root|android_user_home)$/iu.test(name)) clean[name] = value
  }
  const pkg = 'com.sxclaw.preview.p' + randomBytes(12).toString('hex')
  const theme = 'Theme.Material' + (input.night ? '' : '.Light') + '.NoActionBar'
  const orientation = input.wide ? 'landscape' : 'portrait'
  const manifest = '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="' + pkg + '">' +
    '<application android:extractNativeLibs="true" android:debuggable="true" android:allowBackup="false" android:theme="@android:style/' + theme + '">' +
    '<activity android:name="com.sxclaw.preview.PreviewActivity" android:exported="true" android:excludeFromRecents="true" android:screenOrientation="' +
    orientation + '"/></application></manifest>'
  const dir = await mkdtemp(join(tmpdir(), 'sx-layout-'))
  const device = ['-s', input.serial]
  const local = (path: string) => join(dir, path)
  async function run(file: string, ...args: string[]) {
    verify()
    const result = await spawnTool(file, args, 45000, clean, undefined, dirname(file))
    if (result.exitCode !== 0) {
      const detail = (result.stderr || result.stdout).trim().slice(-750)
      problem('Android layout rendering failed. ' + detail)
    }
    return result.stdout
  }
  let installed = false
  try {
    await mkdir(join(dir, 'res', 'layout'), { recursive: true })
    await mkdir(join(dir, 'dex'))
    await writeFile(join(dir, 'AndroidManifest.xml'), manifest)
    let owner = ''
    if (input.compiled && projectApk) {
      const entry = await lstat(projectApk)
      if (!entry.isFile() || entry.size > 192 * 1024 * 1024 || resolve(projectApk) !== await realpath(projectApk))
        problem('Choose a regular project APK up to 192 MiB.')
      await copyFile(projectApk, local('project.apk'))
      await run(jdk.javaPath, '-jar', signer, 'verify', local('project.apk'))
      const info = await run(aapt,'dump','badging',local('project.apk'))
      owner = info.match(/^package: name='([a-zA-Z0-9_.]+)'/mu)?.[1] ?? ''
      if (!owner || !/^application-debuggable\s*$/mu.test(info))
        problem('This is not a debuggable APK. Build the Debug variant and select its APK.')
    }
    const code = activity.replace('$night', input.night ? 'YES' : 'NO').replace('$owner', owner).replace('$style', input.compiled?.theme ?? '')
      .replace('$layout', input.compiled?.layout ?? 'screen')
    await writeFile(local('PreviewActivity.java'), code)
    const placeholder = '<View xmlns:android="http://schemas.android.com/apk/res/android" android:layout_width="match_parent" android:layout_height="match_parent"/>'
    await writeFile(local('res/layout/screen.xml'), input.compiled ? placeholder : input.xml)
    await run(aapt, 'compile', '--dir', local('res'), '-o', local('compiled.zip'))
    await run(aapt, 'link', '-o', local('layout.apk'), '-I', android, '--manifest', local('AndroidManifest.xml'),
      '--min-sdk-version', '26', '--target-sdk-version', '34', local('compiled.zip'))
    await run(jdk.javacPath, '-proc:none', '-source', '8', '-target', '8', '-classpath', android, '-d', dir, local('PreviewActivity.java'))
    await run(jdk.javaPath, '-cp', d8, 'com.android.tools.r8.D8', '--lib', android, '--min-api', '26',
      '--output', local('dex'), local('com/sxclaw/preview/PreviewActivity.class'))
    await run(jar, 'uf', local('layout.apk'), '-C', local('dex'), 'classes.dex')
    if (input.compiled) {
      await writeFile(local('LayoutPackage.java'), packageSource)
      let abis='-'
      if (input.compiled.native) {
        abis=(await run(adb,...device,'shell','getprop','ro.product.cpu.abilist')).trim()
        if(!/^[a-z0-9_-]+(?:,[a-z0-9_-]+){0,10}$/u.test(abis)) problem('Could not identify the emulator ABI. Restart the emulator.')
      }
      const overlay: string[] = []
      if (input.compiled.useBuffer) {
        // Compile this XML separately. Resolve references against the original
        // resource table so compiled custom views still see the same R IDs.
        const layout = input.compiled.layout
        await mkdir(local('overlay/res/layout'),{recursive:true})
        const xml = input.xml.replace(/(["'])@\+id\//gu,'$1@id/')
        await writeFile(local('overlay/res/layout/'+layout+'.xml'),xml)
        await writeFile(local('overlay/AndroidManifest.xml'),'<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="'+owner+'"><application/></manifest>')
        await run(aapt,'compile','--dir',local('overlay/res'),'-o',local('edits.zip'))
        // The temporary table is discarded. Keep Android attributes in the
        // single XML we copy instead of generating layout-vNN alternatives.
        await run(aapt,'link','--no-auto-version','--min-sdk-version','26',
          '--target-sdk-version','34','--allow-reserved-package-id','--package-id','0x7e',
          '-o',local('edits.apk'),'-I',android,'-I',local('project.apk'),
          '--manifest',local('overlay/AndroidManifest.xml'),local('edits.zip'))
        overlay.push(local('edits.apk'), layout)
      }
      await run(jdk.javaPath,'-Xmx256m',local('LayoutPackage.java'),local('layout.apk'),local('project.apk'),local('combined.apk'),abis,...overlay)
    }
    await run(align, '-f', '4', local(input.compiled ? 'combined.apk' : 'layout.apk'), local('aligned.apk'))
    // This key is discarded with the preview, never used for project builds.
    const password = randomBytes(16).toString('hex')
    await run(keytool, '-genkeypair', '-alias', 'preview', '-keyalg', 'RSA', '-keystore', local('preview.p12'),
      '-storepass', password, '-keypass', password, '-dname', 'CN=SXCLAW', '-validity', '2', '-noprompt')
    await run(jdk.javaPath, '-jar', signer, 'sign', '--ks', local('preview.p12'), '--ks-pass', 'pass:' + password,
      '--out', local('preview.apk'), local('aligned.apk'))
    const output = await run(adb, ...device, 'install', '-R', local('preview.apk'))
    if (!/\bSuccess\b/u.test(output)) problem('The emulator rejected the temporary layout app. ' + output.slice(-400))
    installed = true
    await run(adb, ...device, 'shell', 'am', 'start', '-W', '-n', pkg + '/com.sxclaw.preview.PreviewActivity')
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      verify()
      const result = await spawnToolBinary(adb, [...device, 'exec-out', 'run-as', pkg, 'cat', 'files/layout.png'], 5000, 12000000, clean)
      verify()
      const bytes = result.bytes
      if(bytes.length===1 && bytes[0]===1) problem('Android could not link a class or native library. Enable native libraries only for a trusted APK and package its JNI dependencies for this emulator ABI.')
      if (bytes.length === 1 && bytes[0] === 0) problem(input.compiled ? 'Android could not inflate this layout. Check its compiled name, theme and custom view dependencies.' : 'Android could not inflate this layout. Use platform widgets and inline values.')
      if (result.truncated) problem('The rendered layout exceeded 12 MB. Choose a smaller emulator.')
      if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
        return { base64: bytes.toString('base64'), bytes: bytes.length, capturedAt: Date.now() }
      }
      await new Promise(resolve => setTimeout(resolve, 300))
    }
    problem('Android did not return a layout image. Unlock the emulator and check the XML for unsupported views.')
  } finally {
    try {
      if (installed) {
        const result = await spawnTool(adb, [...device, 'uninstall', pkg], 30000, clean, undefined, dirname(adb))
        if (result.exitCode !== 0) problem('Could not remove the temporary preview app ' + pkg + ' from ' + input.serial)
      }
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 8 })
    }
  }
}
