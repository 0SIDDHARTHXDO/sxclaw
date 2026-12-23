import { dropdownValues, pickDropdown } from './custom-select'
import {test,expect} from 'playwright/test'
import {launchApp,closeApp,enterApp,enterCode,openFolder} from './harness'
import {mkdtemp,writeFile,readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {zipSync,strToU8} from 'fflate'

for(const split of [false,true])test(split?'WinForms toolbox resolves a two-assembly VSIX and runs its inherited designer':'WinForms toolbox imports a declared VSIX assembly, builds and runs its embedded designer',async({},info)=>{
  const sample=process.env.SXCLAW_METER_KIT
  const plus=process.env.SXCLAW_METER_PLUS
  test.skip(!sample||(split&&!plus)||process.platform!=='win32')
  const type=split?'AlarmMeter':'Meter'
  const root=await mkdtemp(join(tmpdir(),'SX Meter Kit '))
  const folder=await mkdtemp(join(tmpdir(),'SX SDK '))
  const sdk=join(folder,'MeterKit.vsix')
  const destination=join(root,'MeterKit.dll')
  const bytes=await readFile(join(sample!,'bin/Debug/net10.0-windows/MeterKit.dll'))
  const child=split?await readFile(join(plus!,'bin/Debug/net10.0-windows/MeterPlus.dll')):undefined
  const manifest=await readFile(join(sample!,'extension.vsixmanifest'),'utf8')
  await writeFile(sdk,zipSync({
    'extension.vsixmanifest':strToU8(split?manifest.replace('<Assets>','<Assets><Asset Type="Microsoft.VisualStudio.ToolboxControl" Path="lib/MeterPlus.dll"/>'):manifest),
    ...(child?{'lib/MeterPlus.dll':child}:{}),
    'lib/MeterKit.dll':bytes,
    'spare/other.dll':strToU8('Never import an undeclared asset')
  }))
  const project=join(root,'Dashboard.csproj')
  await writeFile(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0-windows</TargetFramework><OutputType>Exe</OutputType><UseWindowsForms>true</UseWindowsForms></PropertyGroup><ItemGroup><Reference Include="MeterKit"><HintPath>MeterKit.dll</HintPath></Reference>'+(split?'<Reference Include="MeterPlus"><HintPath>MeterPlus.dll</HintPath></Reference>':'')+'</ItemGroup></Project>')
  const file=join(root,'Monitor.Designer.cs')
  await writeFile(file,`using System;
using System.Windows.Forms;
public class Monitor:Form {
    public Monitor(){InitializeComponent();}
    private void InitializeComponent()
    {
        ClientSize = new System.Drawing.Size(320, 120);
    }
    [STAThread] public static int Main(){
        using var form=new Monitor();
        return form.Controls.Count==1 && form.Controls[0] is StudioTools.${type} m && m.Level==20 ? 0 : 1;
    }
}`)
  const app=await launchApp()
  try{
    const {page}=app
    await enterApp(page);await enterCode(page);await openFolder(page,root)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
    const close=page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
    await page.addLocatorHandler(close,()=>close.click())
    await page.locator('.code-tree').getByText('Monitor.Designer.cs',{exact:true}).click()
    await page.getByRole('button',{name:'Form layout',exact:true}).click()
    const ui=page.getByRole('region',{name:'Windows Forms layout'})
    await ui.getByText('Add control',{exact:true}).click()
    await ui.getByText('Choose items…',{exact:true}).click()
    const vendor=process.env.SXCLAW_VENDOR_PACKAGES
    if(vendor&&!split){
      await app.app.evaluate(({dialog},file)=>{
        const {showOpenDialog,showMessageBox}=dialog
        dialog.showOpenDialog=(async()=>{
          dialog.showOpenDialog=showOpenDialog
          return {canceled:false,filePaths:[file]}
        }) as typeof showOpenDialog
        dialog.showMessageBox=(async(...args:unknown[])=>{
          dialog.showMessageBox=showMessageBox
          const prompt=args.at(-1) as {buttons:string[]}
          const response=prompt.buttons.indexOf('net10.0-windows7.0')
          if(response<1)throw Error('Expected an explicit .NET 10 framework choice')
          return {response,checkboxChecked:false}
        }) as typeof showMessageBox
      },join(vendor,'c1.win.input.11.0.20262.845.nupkg'))
      await ui.getByText('Browse DLL, VSIX or NuGet…',{exact:true}).click()
      await expect(ui.getByLabel('Discovered controls',{exact:true})).toHaveValue('C1.Win.Input.C1PictureBox',{timeout:30000})
      await expect(ui.getByText(/1 control found/)).toBeVisible()
      await expect(ui.getByText(/Vendor design tools detected/)).toBeVisible()
      await expect(ui.getByText(/Review the publisher licence/)).toBeVisible()
      await ui.screenshot({path:info.outputPath('vendor-inspection.png')})
    }
    const suite=process.env.SXCLAW_VENDOR_SUITE
    if(suite&&!split)for(const [target,type,ids] of [
      ['net10.0-windows7.0','C1.Win.Input.C1Button',['c1.win.input.11.0.20262.845','c1.win.11.0.20262.845']],
      ['net8.0-windows','DevExpress.XtraGrid.GridControl',['devexpress.win.grid.26.1.7','devexpress.win.navigation.26.1.7','devexpress.utils.26.1.7','devexpress.win.26.1.7']]
    ] as const){
      const files=ids.map(id=>join(suite,id+'.nupkg'))
      await app.app.evaluate(({dialog},{files,target})=>{
        const {showOpenDialog,showMessageBox}=dialog
        dialog.showOpenDialog=(async(...args:unknown[])=>{
          dialog.showOpenDialog=showOpenDialog
          const options=args.at(-1) as {properties:string[]}
          if(!options.properties.includes('multiSelections'))throw Error('Missing multi-select')
          return {canceled:false,filePaths:files}
        }) as typeof showOpenDialog
        dialog.showMessageBox=(async(...args:unknown[])=>{
          dialog.showMessageBox=showMessageBox
          const response=(args.at(-1) as {buttons:string[]}).buttons.indexOf(target)
          if(response<1)throw Error('Framework not offered')
          return {response,checkboxChecked:false}
        }) as typeof showMessageBox
      },{files,target})
      await ui.getByText('Browse DLL, VSIX or NuGet\u2026',{exact:true}).click()
      const options=ui.getByLabel('Discovered controls',{exact:true})
      expect(await dropdownValues(options)).toContain(type)
      const filter=ui.getByLabel('Filter discovered controls')
      await filter.fill('no_such_type')
      await expect(ui.getByText(/No matching controls/)).toBeVisible()
      await filter.fill(type.split('.').pop()!)
      await pickDropdown(options, type)
      await expect(options).toHaveAttribute('data-value', type)
      await expect(ui.getByText(/Review the publisher licence/)).toBeVisible()
      await ui.screenshot({path:info.outputPath(type+'.png')})
    }
    const destinations=[{name:'MeterKit.dll',file:destination}]
    if(split)destinations.unshift({name:'MeterPlus.dll',file:join(root,'MeterPlus.dll')})
    await app.app.evaluate(({dialog},{sdk,destinations})=>{
      const {showOpenDialog,showMessageBox,showSaveDialog}=dialog
      dialog.showOpenDialog=(async()=>{
        dialog.showOpenDialog=showOpenDialog
        return {canceled:false,filePaths:[sdk]}
      }) as typeof showOpenDialog
      dialog.showMessageBox=(async(...args:unknown[])=>{
        if(destinations.length===1)dialog.showMessageBox=showMessageBox
        const input=args.at(-1) as {message:string;defaultId:number}
        if(!input.message.includes(destinations[0]!.name)||input.defaultId!==0)throw Error('Expected a library export review')
        return {response:1,checkboxChecked:false}
      }) as typeof showMessageBox
      dialog.showSaveDialog=(async()=>{
        if(destinations.length===1)dialog.showSaveDialog=showSaveDialog
        return {canceled:false,filePath:destinations.shift()!.file}
      }) as typeof showSaveDialog
    },{sdk,destinations})
    await ui.getByText('Browse DLL, VSIX or NuGet…',{exact:true}).click()
    await expect(ui.getByLabel('Discovered controls',{exact:true})).toHaveValue('StudioTools.'+type,{timeout:30000})
    await expect(ui.getByLabel('Discovered controls',{exact:true}).locator('option')).toHaveCount(split?2:1)
    if(child)expect((await readFile(join(root,'MeterPlus.dll'))).equals(child)).toBe(true)
    expect((await readFile(destination)).equals(bytes)).toBe(true)
    await ui.getByRole('button',{name:'Add to toolbox'}).click()
    await ui.getByRole('button',{name:'Insert StudioTools.'+type}).click()
    const key=split?'customAlarmMeter1':'customMeter1'
    await expect(ui.getByTitle(type+' · '+key)).toBeVisible()
    await page.locator('.code-save-button').click()
    await expect.poll(()=>readFile(file,'utf8')).toContain('new global::StudioTools.'+type+'()')
    const exec=promisify(execFile)
    const options={cwd:root,windowsHide:true,timeout:60000}
    await exec('dotnet.exe',['build','--disable-build-servers'],options)
    await exec(join(root,'bin/Debug/net10.0-windows/Dashboard.exe'),[],options)
    const catalog=await page.evaluate(()=>window.desktopApi.codetasks.detect())
    if(!catalog.ok)throw Error(catalog.error.message)
    const task=catalog.data.tasks.find(t=>t.id.startsWith('dotnet:designer:WinForms:'))
    const diagnostics:string[]=[]
    page.on('console',message=>{if(message.text().startsWith('Control capture: '))diagnostics.push(message.text())})
    await page.evaluate(()=>{window.desktopApi.codetasks.onEvent(event=>{
      if(event.type==='output' && event.stream==='stderr')console.warn('Control capture: '+event.chunk)
    })})
    const capture=await page.evaluate(taskId=>window.desktopApi.codetasks.run({taskId}),task!.id)
    if(!capture.ok)throw Error(capture.error.message)
    await expect.poll(async()=>{
      const run=await page.evaluate(async id=>{
        const state=await window.desktopApi.codetasks.getState()
        if(!state.ok)throw Error(state.error.message)
        return state.data.runs.find(r=>r.id===id)
      },capture.data.id)
      if(run?.state==='failed')throw Error('Control capture failed: '+JSON.stringify(run).slice(-1800)+' '+diagnostics.join(' ').slice(-1200))
      return (await readdir(root)).some(f=>f.endsWith('.controls.json'))
    },{timeout:90000}).toBe(true)
    const preview=(await readdir(root)).find(f=>f.endsWith('.controls.json'))!
    await page.locator('.code-tree').getByText(preview,{exact:true}).click()
    await page.getByRole('button',{name:'Compiled preview'}).click()
    const panel=page.getByRole('region',{name:'Compiled controls'})
    await pickDropdown(panel.getByLabel('Control class'), {label:'Monitor'})
    await panel.getByRole('button',{name:'Start live designer'}).click()
    const live=panel.getByRole('region',{name:'Interactive designer'})
    await pickDropdown(live.getByLabel('Inspect control'), key)
    await live.getByRole('button',{name:'Load project designer'}).click()
    await expect(live.getByLabel('Designer / Percent')).toHaveValue('20')
    const calibrate=live.getByRole('button',{name:'Calibrate meter'})
    await expect(calibrate).toHaveCount(1)
    await calibrate.click()
    await expect(live.getByLabel('Designer / Percent')).toHaveValue('90')
    await expect(calibrate).toHaveCount(0)
    await live.getByRole('button',{name:'Normalize level'}).click()
    await expect(live.getByLabel('Designer / Percent')).toHaveValue('75')
    await live.getByRole('button',{name:'Focus designer'}).click()
    await expect(page.locator('dialog.sx-live-frame:modal')).toBeVisible()
    await live.screenshot({path:info.outputPath(split?'split-meter.png':'imported-meter.png')})
    await page.keyboard.press('Escape')
    await expect(live.getByRole('button',{name:'Focus designer'})).toBeVisible()
    await live.getByRole('button',{name:'Stop designer'}).click()
  }finally{await closeApp(app)}
})
