import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { renderNativeLayout } from './android-native-layout'

const avd = process.env.SXCLAW_LAYOUT_QA
const optedIn = avd === 'SXCLAWlab14' || avd === 'AstraWarehouse'
const sample = { serial:avd === 'AstraWarehouse' ? 'emulator-5584' : 'emulator-5582', wide:false, night:false, xml:
  '<RelativeLayout xmlns:android="http://schemas.android.com/apk/res/android" android:layout_width="match_parent" android:layout_height="match_parent" android:background="#202224">' +
  '<TextView android:layout_centerInParent="true" android:text="SXCLAW" android:textColor="#84efbc" android:textSize="36sp" android:layout_width="wrap_content" android:layout_height="wrap_content"/>' +
  '</RelativeLayout>' }

it('blocks physical devices, lost ownership and active XML content before building', async () => {
  for (const input of [{ ...sample, serial:'1234' }, { ...sample, xml:'<!DOCTYPE view>' }, { ...sample, xml:'<WebView />' }]) {
    await expect(renderNativeLayout(input,'',{},()=>{})).rejects.toThrow(/standalone/)
  }
  for (const compiled of [{layout:'../orders',theme:''}, {layout:'orders',theme:'bad"theme'}]) {
    await expect(renderNativeLayout({...sample,compiled},'',{},()=>{},'debug.apk')).rejects.toThrow(/resource name/)
  }
  await expect(renderNativeLayout(sample,'',{},()=>{ throw Error('owner') })).rejects.toThrow('owner')
})

it.runIf(optedIn)('renders real Android widgets and removes its temporary app', async () => {
  const adb = join(process.env.ANDROID_HOME!, 'platform-tools', 'adb.exe')
  const device = (...args:string[])=>execFileSync(adb,['-s', sample.serial,...args],{encoding:'utf8'}).trim()
  expect(device('emu','avd','name').split(/\r?\n/u)[0]?.trim()).toBe(avd)
  const packages = () => device('shell','pm','list','packages','com.sxclaw.preview')
  const before = packages()
  const result = await renderNativeLayout(sample,adb,process.env,()=>{})
  expect(packages()).toBe(before)
  const bytes = Buffer.from(result.base64,'base64')
  expect(bytes.readUInt32BE(16)).toBeLessThan(bytes.readUInt32BE(20))
  if (process.env.SXCLAW_LAYOUT_PNG) writeFileSync(process.env.SXCLAW_LAYOUT_PNG, bytes)
  const apk = process.env.SXCLAW_DEBUG_LAYOUT_APK
  if (apk) {
    const request = {...sample,compiled:{layout:'orders',theme:'Sales'}}
    const shot = await renderNativeLayout(request,adb,process.env,()=>{},apk)
    expect(packages()).toBe(before)
    const image = Buffer.from(shot.base64,'base64')
    expect(image.equals(bytes)).toBe(false)
    if(process.env.SXCLAW_LAYOUT_PNG) writeFileSync(process.env.SXCLAW_LAYOUT_PNG+'.compiled.png',image)
    const xml = '<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android" android:orientation="vertical" android:background="@color/panel" android:layout_width="match_parent" android:layout_height="match_parent">' +
      '<com.sxclaw.sample.OrderBadge android:layout_width="match_parent" android:layout_height="wrap_content"/>' +
      '<TextView android:layout_width="match_parent" android:layout_height="wrap_content" android:text="Draft 73" android:gravity="center" android:textSize="24sp" android:background="#5B36CD"/>' +
      '<include layout="@layout/price"/></LinearLayout>'
    const edited = await renderNativeLayout({...request,xml,night:true,compiled:{...request.compiled,useBuffer:true}},adb,process.env,()=>{},apk)
    const draft = Buffer.from(edited.base64,'base64')
    expect(draft.equals(image)).toBe(false)
    expect(packages()).toBe(before)
    if(process.env.SXCLAW_LAYOUT_PNG) writeFileSync(process.env.SXCLAW_LAYOUT_PNG+'.draft.png',draft)
  }
},180000)

it.runIf(optedIn && process.env.SXCLAW_INVOICE_APK)('loads a JNI view with two linked libraries only when explicitly selected',async()=>{
  const adb=join(process.env.ANDROID_HOME!, 'platform-tools','adb.exe')
  const device=(...args:string[])=>execFileSync(adb,['-s',sample.serial,...args],{encoding:'utf8'}).trim()
  expect(device('emu','avd','name').split(/\r?\n/u)[0]?.trim()).toBe(avd)
  const packages=()=>device('shell','pm','list','packages','com.sxclaw.preview')
  const before=packages()
  const render=(native:boolean)=>renderNativeLayout({...sample,compiled:{layout:'invoice',theme:'Sales',native}},adb,process.env,()=>{},process.env.SXCLAW_INVOICE_APK)
  await expect(render(false)).rejects.toThrow(/native library/)
  expect(packages()).toBe(before)
  const image=Buffer.from((await render(true)).base64,'base64')
  expect(image.readUInt32BE(16)).toBeGreaterThan(300)
  expect(packages()).toBe(before)
  if(process.env.SXCLAW_LAYOUT_PNG) writeFileSync(process.env.SXCLAW_LAYOUT_PNG+'.jni.png',image)
},180000)
