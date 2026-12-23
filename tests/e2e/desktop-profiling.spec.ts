import { pickDropdown } from './custom-select'
import {test,expect,type Page} from 'playwright/test'
import {mkdtemp,writeFile,rm,readdir,mkdir,readFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {launchApp,closeApp,openFolder,enterApp,enterCode} from './harness'
import {projectTemplateFiles} from '../../apps/desktop/src/main/code-project-templates'

async function workspace(page:Page,root:string){
  await enterApp(page)
  await enterCode(page)
  await openFolder(page,root)
  const trust=page.locator('.trust-bar-state')
  if(await trust.getAttribute('data-trust')!=='trusted')await trust.click()
  await expect(trust).toHaveAttribute('data-trust','trusted')
  const close=page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
  await page.addLocatorHandler(close,()=>close.click())
}
async function run(page:Page,prefix:string){
  const catalog=await page.evaluate(()=>window.desktopApi.codetasks.detect())
  if(!catalog.ok)throw Error(catalog.error.message)
  const taskId=catalog.data.tasks.find(t=>t.id.startsWith(prefix))?.id
  if(!taskId)throw Error('Missing '+prefix+' from '+catalog.data.tasks.map(t=>t.id).join(','))
  const result=await page.evaluate(taskId=>window.desktopApi.codetasks.run({taskId}),taskId)
  if(!result.ok)throw Error(result.error.message)
  await expect.poll(()=>page.evaluate(async id=>{
    const state=await window.desktopApi.codetasks.getState()
    if(!state.ok)throw Error(state.error.message)
    const run=state.data.runs.find(r=>r.id===id)
    if(run?.state==='failed')throw Error(JSON.stringify(run))
    return run?.state
  },result.data.id),{timeout:90000}).toBe('passed')
}
for(const framework of ['WinForms','WPF']){
  test(framework+' constructor rendering and real painted pixels',async({},info)=>{
    test.skip(process.platform!=='win32'||process.env.SXCLAW_REAL_MSVC!=='1')
    const root=await mkdtemp(join(tmpdir(),'sx-controls '))
    const flag=framework==='WinForms'?'UseWindowsForms':'UseWPF'
    await writeFile(join(root,'Chart.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0-windows</TargetFramework><OutputType>Exe</OutputType><'+flag+'>true</'+flag+'></PropertyGroup></Project>')
    const body=framework==='WinForms'?
      'using System.Windows.Forms; using System.Drawing; public class Meter:Control { [System.ComponentModel.DefaultValue(35)] public int Amount{get;set;}=35; protected override void OnClick(System.EventArgs e){Amount++;} public Meter(){ Width=160; Height=80; } protected override void OnPaint(PaintEventArgs e){ e.Graphics.Clear(Color.FromArgb(Amount,121,191)); } }':
      'using System.Windows; using System.Windows.Media; public class Meter:FrameworkElement { public int Amount{get;set;}=35; public Meter(){ MouseDown+=(s,e)=>Amount++; Width=160; Height=80; } protected override void OnRender(DrawingContext c){c.DrawRectangle(new SolidColorBrush(Color.FromRgb((byte)Amount,121,191)),null,new Rect(0,0,160,80));} }'
    const factory=framework==='WinForms'?
       ` public class Calibration:System.ComponentModel.Design.DesignerActionList {
        public Calibration(System.ComponentModel.IComponent control):base(control){}
        public int Gain {get=>((Meter)Component).Amount/2;set=>((Meter)Component).Amount=value*2;}
        public override System.ComponentModel.Design.DesignerActionItemCollection GetSortedActionItems() =>
          new System.ComponentModel.Design.DesignerActionItemCollection {
            new System.ComponentModel.Design.DesignerActionPropertyItem(nameof(Gain),"Gain"),
            new System.ComponentModel.Design.DesignerActionMethodItem(this,nameof(Calibrate),"Calibrate meter")
          };
        public void Calibrate(){
          var host=(System.ComponentModel.Design.IDesignerHost)Component.Site.GetService(typeof(System.ComponentModel.Design.IDesignerHost));
          var selection=(System.ComponentModel.Design.ISelectionService)Component.Site.GetService(typeof(System.ComponentModel.Design.ISelectionService));
          if(selection.PrimarySelection!=Component)throw new System.Exception("Wrong selection");
          using(var tx=host.CreateTransaction("Adjust meter")){
            ((Meter)Component).Amount=84;
            tx.Commit();
          }
        }
      }
      public class MeterDesigner:System.ComponentModel.Design.ComponentDesigner {
        public override System.ComponentModel.Design.DesignerActionListCollection ActionLists =>
          new System.ComponentModel.Design.DesignerActionListCollection{new Calibration(Component)};
        public override System.ComponentModel.Design.DesignerVerbCollection Verbs => new System.ComponentModel.Design.DesignerVerbCollection {
          new System.ComponentModel.Design.DesignerVerb("Reset meter",(s,e)=>((Meter)Component).Amount=23),
          new System.ComponentModel.Design.DesignerVerb("Unavailable",(s,e)=>{}){Enabled=false}
        };
      }
      [System.ComponentModel.Designer(typeof(MeterDesigner))]
      public class SampleData:Meter { private SampleData(int value){Amount=value; KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Right)Amount+=7;};} public static SampleData CreateDesignPreview(){return new SampleData(60);} }`:
      ` public class MeterCommand:System.Windows.Input.ICommand {
         readonly Meter target;readonly bool enabled;
         public MeterCommand(Meter target,bool enabled){this.target=target;this.enabled=enabled;}
         public event System.EventHandler CanExecuteChanged{add{}remove{}}
         public bool CanExecute(object p)=>enabled;
         public void Execute(object p)=>target.Amount=78;
      }
      public class SampleData:Meter {
        public System.Windows.Input.ICommand Calibrate=>new MeterCommand(this,true);
        public System.Windows.Input.ICommand Unavailable=>new MeterCommand(this,false);
        [System.ComponentModel.Browsable(false)] public System.Windows.Input.ICommand Hidden=>Calibrate;
        private SampleData(int value){Amount=value; KeyDown+=(s,e)=>{if(e.Key==System.Windows.Input.Key.Right)Amount+=7;};} public static SampleData CreateDesignPreview(){return new SampleData(60);} }`
    await writeFile(join(root,'Meter.cs'),body+factory+' public class Program { public static void Main(){ throw new System.Exception("Do not run Main"); } } public class NeedsData:Meter { public NeedsData(int n){} }')
    await promisify(execFile)('dotnet.exe',['build','--disable-build-servers','-p:NuGetAudit=false'],{cwd:root,windowsHide:true})
    const app=await launchApp()
    try{
      const {page}=app
      await workspace(page,root)
      expect((await readdir(root)).some(f=>f.endsWith('.controls.json'))).toBe(false)
      await run(page,'dotnet:designer:'+framework)
      const file=(await readdir(root)).find(f=>f.endsWith('.controls.json'))!
      await page.locator('.code-tree').getByText(file,{exact:true}).click()
      await page.getByRole('button',{name:'Compiled preview'}).click()
      const panel=page.getByRole('region',{name:'Compiled controls'})
      await pickDropdown(panel.getByLabel('Control class'), {label:'Meter'})
      const preview=panel.getByRole('img')
      await expect(preview).toBeVisible()
      const sample=await preview.evaluate(async (img:HTMLImageElement)=>{
        await img.decode()
        const ctx=document.createElement('canvas').getContext('2d')!
        ctx.drawImage(img,0,0)
        return [img.naturalWidth,img.naturalHeight,...ctx.getImageData(60,30,1,1).data]
      })
      expect(sample).toEqual([160,80,35,121,191,255])
      await pickDropdown(panel.getByLabel('Preview scale'), '200')
      await expect.poll(async()=>(await preview.boundingBox())?.width).toBe(320)
      await panel.screenshot({path:info.outputPath('control.png')})
      await panel.getByRole('button',{name:'Start live designer'}).click()
      const live=panel.getByRole('region',{name:'Interactive designer'})
      const prop=live.getByLabel('Amount',{exact:true})
      const photo=live.getByRole('img',{name:/^Live (Meter|SampleData)$/u})
      await expect(prop).toHaveValue('35')
      await prop.fill('wrong type')
      await prop.press('Enter')
      await expect(live.getByRole('alert')).toBeVisible()
      await expect(prop).toHaveValue('35')
      await prop.fill('91')
      await prop.press('Enter')
      await expect(live.getByRole('button',{name:'Undo property'})).toBeEnabled()
      const red=()=>photo.evaluate(async(img:HTMLImageElement)=>{
        await img.decode()
        const c=document.createElement('canvas').getContext('2d')!
        c.drawImage(img,0,0);return c.getImageData(15,20,1,1).data[0]
      })
      await expect.poll(red).toBe(91)
      await live.getByRole('button',{name:'Undo property'}).click()
      await expect.poll(red).toBe(35)
      await live.getByRole('button',{name:'Redo property'}).click()
      await expect.poll(red).toBe(91)
      await photo.click({position:{x:15,y:20}})
      await expect(prop).toHaveValue('92')
      await expect.poll(red).toBe(92)
      await live.getByText('Export edited properties').click()
      await pickDropdown(live.getByLabel('Export format'), 'cs')
      await expect(live.getByLabel('Edited properties')).toHaveValue(/Amount[\s\S]*92/u)
      await pickDropdown(live.getByLabel('Export format'), 'json')
      expect(JSON.parse(await live.getByLabel('Edited properties').inputValue()).properties.Amount).toBe('92')
      await live.screenshot({path:info.outputPath('interactive.png')})
      await live.getByRole('button',{name:'Stop designer'}).click()
      await expect(photo).toHaveCount(0)
      await pickDropdown(panel.getByLabel('Control class'), {label:'SampleData'})
      await panel.getByRole('button',{name:'Start live designer'}).click()
      await expect(prop).toHaveValue('60')
      await pickDropdown(live.getByLabel('Control key'), 'Right')
      await live.getByRole('button',{name:'Send key'}).click()
      await expect(prop).toHaveValue('67')
      if(framework==='WinForms'){
        await live.getByRole('button',{name:'Load project designer'}).click()
        await expect(live.getByRole('button',{name:'Unavailable'})).toHaveCount(0)
        await live.getByRole('button',{name:'Reset meter'}).click()
        await expect(prop).toHaveValue('23')
        await expect.poll(red).toBe(23)
        await live.getByRole('button',{name:'Calibrate meter'}).click()
        await expect(prop).toHaveValue('84')
        await expect.poll(red).toBe(84)
        const gain=live.getByLabel('Designer / Gain',{exact:true})
        await expect(gain).toHaveValue('42')
        await gain.fill('48')
        await gain.press('Enter')
        await expect(prop).toHaveValue('96')
        await expect.poll(red).toBe(96)
        await live.screenshot({path:info.outputPath('smart-tag.png')})
      }else{
        await live.getByRole('button',{name:'Load project designer'}).click()
        await expect(live.getByRole('button',{name:'Calibrate'})).toBeVisible()
        for(const name of ['Hidden','Unavailable'])await expect(live.getByRole('button',{name})).toHaveCount(0)
        await live.getByRole('button',{name:'Calibrate'}).click()
        await expect(prop).toHaveValue('78')
        await expect.poll(red).toBe(78)
      }
      await live.screenshot({path:info.outputPath('factory.png')})
      await live.getByRole('button',{name:'Stop designer'}).click()
      await pickDropdown(panel.getByLabel('Control class'), {label:'NeedsData'})
      await expect(panel).toContainText('Requires a public parameterless constructor')
    }finally{
      await closeApp(app)
      await rm(root,{recursive:true,force:true,maxRetries:5})
    }
  })
}

test('loads a ControlDesigner from a separate project assembly',async({},info)=>{
  const root=process.env.SXCLAW_SMART_METER
  test.skip(!root || process.platform!=='win32')
  const app=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root!}})
  try{
    const {page}=app
    await workspace(page,root!)
    const before=await readdir(root!)
    await run(page,'dotnet:designer:WinForms')
    const file=(await readdir(root!)).find(f=>f.endsWith('.controls.json')&&!before.includes(f))
    if(!file)throw Error('No new compiled preview')
    await page.locator('.code-tree').getByText(file,{exact:true}).click()
    await page.getByRole('button',{name:'Compiled preview'}).click()
    const panel=page.getByRole('region',{name:'Compiled controls'})
    await pickDropdown(panel.getByLabel('Control class'), {label:'LevelMeter'})
    await panel.getByRole('button',{name:'Start live designer'}).click()
    const live=panel.getByRole('region',{name:'Interactive designer'})
    const level=live.getByLabel('Level',{exact:true})
    await expect(level).toHaveValue('20')
    await live.getByRole('button',{name:'Load project designer'}).click()
    await live.getByRole('button',{name:'Normalize level'}).click()
    await expect(level).toHaveValue('75')
    const percent=live.getByLabel('Designer / Percent',{exact:true})
    await percent.fill('90')
    await percent.press('Enter')
    await expect(level).toHaveValue('90')
    await expect.poll(()=>live.getByRole('img').evaluate(async(img:HTMLImageElement)=>{
      await img.decode()
      const ctx=document.createElement('canvas').getContext('2d')!
      ctx.drawImage(img,0,0)
      return [170,190].map(x=>ctx.getImageData(x,20,1,1).data[1])
    })).toEqual([179,35])
    await live.screenshot({path:info.outputPath('external-designer.png')})
    await live.getByRole('button',{name:'Stop designer'}).click()
  }finally{await closeApp(app)}
})

test('loads the Microsoft DataGridView designer and edits grid behaviour',async({},info)=>{
  const root=process.env.SXCLAW_GRID_DESIGNER
  test.skip(!root || process.platform!=='win32')
  const app=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root!}})
  try{
    const {page}=app
    await workspace(page,root!)
    const before=await readdir(root!)
    await run(page,'dotnet:designer:WinForms')
    const file=(await readdir(root!)).find(f=>f.endsWith('.controls.json')&&!before.includes(f))
    if(!file)throw Error('No new compiled preview')
    await page.locator('.code-tree').getByText(file,{exact:true}).click()
    await page.getByRole('button',{name:'Compiled preview'}).click()
    const panel=page.getByRole('region',{name:'Compiled controls'})
    await pickDropdown(panel.getByLabel('Control class'), {label:'Inventory'})
    await panel.getByRole('button',{name:'Start live designer'}).click()
    const live=panel.getByRole('region',{name:'Interactive designer'})
    await live.getByRole('button',{name:'Load project designer'}).click()
    await expect(live.getByRole('button',{name:'Edit Columns...',exact:true})).toBeVisible()
    const adding=live.getByLabel('Designer / Enable Adding',{exact:true})
    const rows=live.getByLabel('AllowUserToAddRows',{exact:true})
    await expect(adding).toHaveAttribute('data-value', 'True')
    await pickDropdown(adding, 'False')
    await expect(rows).toHaveAttribute('data-value', 'False')
    await live.screenshot({path:info.outputPath('inventory.png')})
    await live.getByRole('button',{name:'Undo property'}).click()
    await expect(rows).toHaveAttribute('data-value', 'True')
    await live.getByRole('button',{name:'Stop designer'}).click()
  }finally{await closeApp(app)}
})

test('Windows heap snapshots and D3D11 hardware GPU timings',async({},info)=>{
  test.skip(process.platform!=='win32'||process.env.SXCLAW_TEST_GPU!=='1')
  const root=await mkdtemp(join(tmpdir(),'sx hardware '))
  for(const {path,content} of projectTemplateFiles('cpp-cmake','metrics')){
    await mkdir(dirname(join(root,path)),{recursive:true})
    await writeFile(join(root,path),content)
  }
  const cmake=join(root,'CMakeLists.txt')
  await writeFile(cmake,(await readFile(cmake,'utf8'))+'\ntarget_link_libraries(metrics PRIVATE d3d11)\n')
  await writeFile(join(root,'src/main.cpp'),"#define SXCLAW_D3D11\n#include \"sxclaw_windows.hpp\"\n#include <cstdio>\n\nint main(){\n    using Microsoft::WRL::ComPtr;\n    sxclaw::WindowsProfile recording;\n    HANDLE h=HeapCreate(0,0,0);\n    if(!h || !recording.heap(h,\"ledger\"))return 2;\n    void* memory=HeapAlloc(h,HEAP_ZERO_MEMORY,262144);\n    if(!memory || !recording.heap(h,\"ledger\"))return 3;\n    if(!HeapFree(h,0,memory) || !recording.heap(h,\"ledger\"))return 4;\n    HeapDestroy(h);\n    ComPtr<ID3D11Device> device;\n    ComPtr<ID3D11DeviceContext> ctx;\n    if(FAILED(D3D11CreateDevice(nullptr,D3D_DRIVER_TYPE_HARDWARE,nullptr,0,nullptr,0,\n       D3D11_SDK_VERSION,&device,nullptr,&ctx)))return 5;\n    D3D11_TEXTURE2D_DESC spec{};\n    spec.Width=1920; spec.Height=1080; spec.ArraySize=1; spec.MipLevels=1;\n    spec.SampleDesc.Count=1; spec.Format=DXGI_FORMAT_R8G8B8A8_UNORM;\n    spec.BindFlags=D3D11_BIND_RENDER_TARGET;\n    ComPtr<ID3D11Texture2D> image,copy;\n    ComPtr<ID3D11RenderTargetView> view;\n    if(FAILED(device->CreateTexture2D(&spec,nullptr,&image)) ||\n       FAILED(device->CreateTexture2D(&spec,nullptr,&copy)) ||\n       FAILED(device->CreateRenderTargetView(image.Get(),nullptr,&view)))return 6;\n    int submissions=0;\n    for(int frame=0;frame<8;++frame){\n        if(!recording.gpu(ctx.Get(),\"1080p clear + copy\",[&]{\n            ++submissions;\n            for(int i=0;i<16;++i){\n                const float rgba[]={i/16.f,frame/8.f,0.75f,1.f};\n                ctx->ClearRenderTargetView(view.Get(),rgba);\n                ctx->CopyResource(copy.Get(),image.Get());\n            }\n        }))return 7;\n    }\n    return submissions==8?0:8;\n}\n")
  const app=await launchApp()
  try{
    const {page}=app
    await workspace(page,root)
    await run(page,'cmake:configure')
    await run(page,'cmake:profile')
    const file=(await readdir(root)).find(f=>f.endsWith('.counters.json'))!
    const contents=await readFile(join(root,file),'utf8')
    await writeFile(info.outputPath('metrics.counters.json'),contents)
    const events=JSON.parse(contents).Events as {name:string;value:number}[]
    expect(events.filter(e=>e.name==='Heap live bytes').map(e=>e.value)).toEqual([0,262144,0])
    const gpu=events.filter(e=>e.name.startsWith('GPU'))
    expect(gpu).toHaveLength(8)
    expect(gpu.every(e=>e.value>0)).toBe(true)
    await page.locator('.code-tree').getByText(file,{exact:true}).click()
    await page.getByRole('button',{name:'Runtime counters'}).click()
    const ui=page.getByRole('region',{name:'Runtime counters'})
    await expect(ui.locator('.sx-counters-plot')).toContainText('262,144')
    await ui.locator('tbody button').filter({hasText:'GPU elapsed'}).click()
    await expect(ui.locator('.sx-counters-plot')).toContainText('8 samples')
    await ui.screenshot({path:info.outputPath('gpu.png')})
  }finally{
    await closeApp(app)
    await rm(root,{recursive:true,force:true,maxRetries:5})
  }
})

test('D3D12 Vulkan and allocation reports in the editor',async({},info)=>{
  const root=process.env.SXCLAW_QA_GRAPHICS
  test.skip(!root||process.platform!=='win32')
  const app=await launchApp()
  try {
    const page=app.page
    await workspace(page,root!)
    const before=new Set(await readdir(root!))
    await run(page,'cmake:profile')
    const created=(await readdir(root!)).filter(f=>!before.has(f))
    const tree=page.locator('.code-tree')
    const select=async(suffix:string)=>{
      const file=created.find(f=>f.endsWith(suffix))
      if(!file)throw Error('No '+suffix+' output')
      const value=await readFile(join(root!,file),'utf8')
      await writeFile(info.outputPath(file),value)
      await tree.getByText(file,{exact:true}).click()
      return JSON.parse(value)
    }
    const report=await select('.allocations.json')
    expect(report.limited).toBe(false)
    await page.getByRole('button',{name:'Allocations',exact:true}).click()
    const panel=page.getByRole('region',{name:'Allocation inspector'})
    await pickDropdown(panel.getByLabel('Block status'), 'live')
    await expect(panel.locator('tbody')).toContainText('4,096')
    await expect(panel.locator('tbody')).not.toContainText('16,384')
    await pickDropdown(panel.getByLabel('Block status'), 'free')
    await expect(panel.locator('tbody')).toContainText('16,384')
    await pickDropdown(panel.getByLabel('Block status'), 'all')
    await panel.screenshot({path:info.outputPath('allocations.png')})
    const metrics=await select('.counters.json')
    await page.getByRole('button',{name:'Runtime counters'}).click()
    const ui=page.getByRole('region',{name:'Runtime counters'})
    for(const api of ['D3D12','Vulkan']){
      const events=metrics.Events.filter((e:{name:string})=>e.name.startsWith(api))
      expect(events).toHaveLength(6)
      expect(events.every((e:{value:number})=>e.value>0)).toBe(true)
      await ui.locator('tbody button').filter({hasText:api}).click()
      await expect(ui.locator('.sx-counters-plot')).toContainText('6 samples')
    }
    await ui.screenshot({path:info.outputPath('both-gpus.png')})
    const previous=new Set(await readdir(root!))
    await run(page,'cmake:replay')
    const replay=(await readdir(root!)).find(f=>!previous.has(f)&&f.endsWith('.counters.json'))
    if(!replay)throw Error('Replay missing')
    const text=await readFile(join(root!,replay),'utf8')
    await writeFile(info.outputPath('replay.counters.json'),text)
    const events=JSON.parse(text).Events
    await tree.getByText(replay,{exact:true}).click()
    await page.getByRole('button',{name:'Runtime counters'}).click()
    for(const api of ['D3D12','Vulkan']){
      const rows=events.filter((e:{name:string;tags:string})=>e.name.startsWith(api)&&e.tags.includes('Replay'))
      expect(rows).toHaveLength(5)
      expect(rows.every((e:{value:number})=>e.value>0)).toBe(true)
      await ui.locator('tbody button').filter({hasText:api}).filter({hasText:'Replay'}).click()
      await expect(ui.locator('.sx-counters-plot')).toContainText('5 samples')
    }
    await ui.screenshot({path:info.outputPath('replay.png')})
  }finally{await closeApp(app)}
})

test('inspects a bounded RDC header in the editor without launching a viewer',async({},info)=>{
  const root=await mkdtemp(join(tmpdir(),'sx-rdc-'))
  const b=Buffer.alloc(180)
  b.write('RDOC');b.writeUInt32LE(258,8);b.writeUInt32LE(76,12);b.write('v1.40',16)
  b[52]=7;b.write('Vulkan',53)
  b.writeUInt32LE(1,80);b.writeBigUInt64LE(64n,84);b.writeBigUInt64LE(128n,92)
  await writeFile(join(root,'header.rdc'),b)
  const app=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root}})
  try{
    const page=app.page
    await workspace(page,root)
    await page.locator('.code-tree').getByText('header.rdc',{exact:true}).click()
    const preview=page.getByRole('region',{name:'RenderDoc capture'})
    await expect(preview).toContainText('Vulkan frame capture')
    await expect(preview).toContainText('64 bytes stored')
    await expect(preview.getByRole('button',{name:'Open in RenderDoc…'})).toBeEnabled()
    await preview.screenshot({path:info.outputPath('header.png')})
  }finally{
    await closeApp(app)
    await rm(root,{recursive:true,force:true,maxRetries:3})
  }
})

test('replays trusted reference captures once on the local GPU',async({},info)=>{
  const root=process.env.SXCLAW_GPU_SAMPLES
  test.skip(!root || process.platform!=='win32')
  test.setTimeout(180000)
  const app=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root!}})
  try{
    const page=app.page
    await workspace(page,root!)
    const confirm=async (approval:boolean)=>app.app.evaluate(({dialog},allow)=>{
      const original=dialog.showMessageBox
      dialog.showMessageBox=(async (...args:unknown[])=>{
        dialog.showMessageBox=original
        const options=args.at(-1) as {title:string;buttons:string[];defaultId:number;message:string}
        if(options.title!=='Open GPU capture'||options.defaultId!==0||options.buttons[1]!=='Replay once')throw Error('Unexpected dialog')
        return {response:allow?1:0,checkboxChecked:false}
      }) as typeof original
    },approval)
    for(const name of ['bridge-RD_1.10.rdc','bigben-RD_1.25.rdc','venise-RD_1.31.rdc',...(process.env.SXCLAW_EXPORT_QA?['d3d12_capture.rdc','vulkan_capture.rdc','warp_capture.rdc']:[])]){

      await page.locator('.code-tree').getByText(name,{exact:true}).click()
      const section=page.getByRole('region',{name:'RenderDoc capture'})
      await expect(section).toContainText(((name.startsWith('d3d12')||name.startsWith('warp'))?'D3D12':name.startsWith('vulkan')?'Vulkan':'D3D11')+' frame capture')
      const button=section.getByRole('button',{name:'Replay once…'})
      await confirm(false)
      await button.click()
      await expect(section.getByRole('status')).toContainText('cancelled')
      await confirm(true)
      await button.click()
      await expect(section.getByRole('status')).toContainText('GPU replay completed',{timeout:50000})
      await section.screenshot({path:info.outputPath(name+'.png')})
    }
    if(process.env.SXCLAW_EXPORT_QA){
      await page.locator('.code-tree').getByText('sample.zip.xml',{exact:true}).click()
      const button=page.getByRole('button',{name:'Replay export…'})
      await confirm(false)
      await button.click()
      await expect(page.getByText('GPU replay cancelled.')).toBeVisible()
      await confirm(true)
      await button.click()
      await expect(page.getByText(/GPU replay completed/)).toBeVisible({timeout:55000})
      await page.screenshot({path:info.outputPath('xml-replay.png')})
    }
  }finally{await closeApp(app)}
})

test('WPF live preview renders Material Design and MahApps, invokes a view command',async({},info)=>{
  const root=process.env.SXCLAW_SHIPPING_CARD
  test.skip(!root || process.platform!=='win32')
  const app=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root!}})
  try{
    const {page}=app
    await workspace(page,root!)
    const before=await readdir(root!)
    await run(page,'dotnet:designer:WPF')
    const file=(await readdir(root!)).find(f=>f.endsWith('.controls.json')&&!before.includes(f))
    if(!file)throw Error('No shipping card preview')
    await page.locator('.code-tree').getByText(file,{exact:true}).click()
    await page.getByRole('button',{name:'Compiled preview'}).click()
    const panel=page.getByRole('region',{name:'Compiled controls'})
    await pickDropdown(panel.getByLabel('Control class'), {label:'ShippingCard'})
    await panel.getByRole('button',{name:'Start live designer'}).click()
    const live=panel.getByRole('region',{name:'Interactive designer'})
    const flag=live.getByLabel('Express',{exact:true})
    await expect(flag).toHaveAttribute('data-value', 'False')
    const img=live.getByRole('img')
    const contents=await img.getAttribute('src')
    await live.getByRole('button',{name:'Load project designer'}).click()
    await live.getByRole('button',{name:'ToggleDelivery'}).click()
    await expect(flag).toHaveAttribute('data-value', 'True')
    await expect.poll(()=>img.getAttribute('src')).not.toBe(contents)
    const frame=await img.getAttribute('src')
    expect(frame).toMatch(/^data:image\/png;base64,iVBOR/u)
    await writeFile(info.outputPath('shipping.png'),Buffer.from(frame!.split(',')[1]!,'base64'))
    await live.getByRole('button',{name:'Stop designer'}).click()
  }finally{await closeApp(app)}
})

test('Krypton compiled order form edits and undoes an actual button',async({},info)=>{
  const root=process.env.SXCLAW_KRYPTON
  test.skip(!root || process.platform!=='win32')
  const app=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root!}})
  try{
    const {page}=app
    await workspace(page,root!)
    const before=await readdir(root!)
    await run(page,'dotnet:designer:WinForms')
    const file=(await readdir(root!)).find(f=>f.endsWith('.controls.json')&&!before.includes(f))
    if(!file)throw Error('No order form preview')
    await page.locator('.code-tree').getByText(file,{exact:true}).click()
    await page.getByRole('button',{name:'Compiled preview'}).click()
    const panel=page.getByRole('region',{name:'Compiled controls'})
    await pickDropdown(panel.getByLabel('Control class'), {label:'Order'})
    await panel.getByRole('button',{name:'Start live designer'}).click()
    const live=panel.getByRole('region',{name:'Interactive designer'})
    await pickDropdown(live.getByLabel('Inspect control'), 'kryptonButton1')
    const img=live.getByRole('img')
    const field=live.getByLabel('Text',{exact:true})
    await expect(field).toHaveValue('Calculate total')
    const initial=await img.getAttribute('src')
    await field.fill('Check order')
    await field.press('Enter')
    await expect.poll(()=>img.getAttribute('src')).not.toBe(initial)
    const frame=await img.getAttribute('src')
    expect(frame).toMatch(/^data:image\/png;base64,iVBOR/u)
    await writeFile(info.outputPath('krypton-order.png'),Buffer.from(frame!.split(',')[1]!,'base64'))
    // The customer textbox and quantity field can look empty in DrawToBitmap
    // even though the managed properties are correct. Check interior ink in
    // the fixed 96-DPI Orders fixture without counting borders or spin arrows.
    const ink=await app.app.evaluate(({nativeImage},uri)=>{
      const image=nativeImage.createFromDataURL(uri)
      if(image.getSize().width!==776)return null
      return [[33,98,112,13],[325,98,24,13]].map(([x,y,width,height])=>{
        const buf=image.crop({x:x!,y:y!,width:width!,height:height!}).toBitmap()
        let ink=0
        for(let i=0;i<buf.length;i+=4)if(buf[i+1]!<145)ink++
        return ink
      })
    },frame!)
    if(ink){
      expect(ink[0]).toBeGreaterThan(35)
      expect(ink[1]).toBeGreaterThan(4)
      await info.attach('Painted input pixels',{body:JSON.stringify(ink),contentType:'application/json'})
    }
    await live.getByRole('button',{name:'Undo property'}).click()
    await expect(field).toHaveValue('Calculate total')
    await live.getByRole('button',{name:'Load project designer'}).click()
    await expect(live).toContainText('Using runtime properties')
    const group=live.getByLabel('Property group',{exact:true})
    await pickDropdown(group, 'StateCommon')
    await pickDropdown(group, 'Back')
    const colour=live.getByLabel('Color1',{exact:true})
    const beforeEdit=await img.getAttribute('src')
    await colour.fill('Orchid')
    await colour.press('Enter')
    await expect(colour).toHaveValue('Orchid')
    await expect.poll(()=>img.getAttribute('src')).not.toBe(beforeEdit)
    const edited=await img.getAttribute('src')
    await writeFile(info.outputPath('krypton-style.png'),Buffer.from(edited!.split(',')[1]!,'base64'))
    await live.getByText('Export edited properties').click()
    await expect(live.getByLabel('Edited properties')).toHaveValue(/this\.kryptonButton1\.StateCommon\.Back.*Color1/s)
    await live.getByRole('button',{name:'Undo property'}).click()
    await expect(colour).toHaveValue('')
    await live.getByRole('button',{name:'Stop designer'}).click()
  }finally{await closeApp(app)}
})
