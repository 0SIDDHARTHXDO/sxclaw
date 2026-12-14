import {it,expect} from 'vitest'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {zipSync,strToU8} from 'fflate'
import {inspectToolbox,exportToolbox} from './toolbox-reader'

const samples=process.env.SXCLAW_DESIGN_SAMPLES
const real=it.runIf(process.platform==='win32'&&!!samples)

real('reads real vendor metadata without exporting libraries',async()=>{
  for(const [sample,dll,target] of [
    ['GunaDesk','Guna.UI2','Guna.UI2.WinForms.Guna2RatingStar'],
    ['KryptonOrders','Krypton.Toolkit','Krypton.Toolkit.KryptonBreadCrumb']
  ] as const){
    const result=await inspectToolbox(join(samples!,sample,'bin/Debug/net10.0-windows',dll+'.dll'))
    expect(result.names).toContain(target)
    expect(result.files).toHaveLength(0)
    console.log(dll,result.names.length,result.digest)
  }
},60000)

real('skips undeclared binaries, traversal, DTDs and shell-only packages and never overwrites a DLL',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'sx-sdk-check-'))
  const sample=join(samples!,'MeterKit')
  const manifest=await readFile(join(sample,'extension.vsixmanifest'),'utf8')
  const lib=await readFile(join(sample,'bin/Debug/net10.0-windows/MeterKit.dll'))
  try{
    const file=join(folder,'Controls.vsix')
    for(const bad of [manifest.replace('ToolboxControl','VsPackage'),manifest.replace('lib/','../lib/'),
      manifest.replace('<PackageManifest','<!DOCTYPE PackageManifest><PackageManifest')]){
      await writeFile(file,zipSync({'extension.vsixmanifest':strToU8(bad),'lib/MeterKit.dll':lib}))
      await expect(inspectToolbox(file)).rejects.toThrow()
    }
    const copy=join(folder,'Export.dll')
    await exportToolbox(copy,lib)
    await expect(exportToolbox(copy,Buffer.from('replacement'))).rejects.toThrow()
    expect((await readFile(copy)).equals(lib)).toBe(true)
    await expect(exportToolbox(join(folder,'Export.exe'),lib)).rejects.toThrow()
  }finally{await rm(folder,{force:true,recursive:true})}
},60000)

real('inspects only the chosen NuGet target and never exports designer code', async()=>{
  const temp=await mkdtemp(join(tmpdir(),'sx-nuget-kit-'))
  try{
    const file=join(temp,'Meter.nupkg')
    const dll=await readFile(join(samples!,'MeterKit/bin/Debug/net10.0-windows/MeterKit.dll'))
    const pkg=zipSync({
      'Kit.nuspec':strToU8('<package><metadata><requireLicenseAcceptance>true</requireLicenseAcceptance></metadata></package>'),
      'lib/net48/Legacy.dll':strToU8('invalid legacy data'),
      'lib/net10.0-windows/Kit.dll':dll,
      'lib/net10.0-windows/Design/WinForms/Server/Hidden.dll':strToU8('ignored')
    })
    await writeFile(file,pkg)
    await expect(inspectToolbox(file,async()=> 'net99')).rejects.toThrow(/framework/)
    const result=await inspectToolbox(file,async targets=>{
      expect(targets.sort()).toEqual(['net10.0-windows','net48'])
      return 'net10.0-windows'
    })
    expect(result).toMatchObject({names:['StudioTools.Meter'],server:true,licence:true,files:[]})
  }finally{await rm(temp,{recursive:true,force:true})}
},60000)

real('follows a base in a sibling assembly only within the selected framework',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'sx-sdk-multi-'))
  try{
    const file=join(temp,'MeterPlus.nupkg')
    const base=await readFile(join(samples!,'MeterPlus/bin/Debug/net10.0-windows/MeterKit.dll'))
    const derived=await readFile(join(samples!,'MeterPlus/bin/Debug/net10.0-windows/MeterPlus.dll'))
    const pkg={
      'MeterPlus.nuspec':strToU8('<package><metadata/></package>'),
      'lib/net10.0-windows/MeterPlus.dll':derived,
      'lib/net48/MeterKit.dll':base
    }
    await writeFile(file,zipSync(pkg))
    const inspect=()=>inspectToolbox(file,async()=> 'net10.0-windows')
    await expect(inspect()).rejects.toThrow(/No recognized/)
    const ref=join(temp,'MeterKit.nupkg')
    const manifest={'MeterKit.nuspec':strToU8('<package><metadata/></package>')}
    await writeFile(ref,zipSync({...manifest,'lib/net10.0-windows/MeterKit.dll':base}))
    const combined=await inspectToolbox(file,undefined,[ref])
    expect(combined).toMatchObject({framework:'net10.0-windows',names:['StudioTools.AlarmMeter','StudioTools.Meter'],files:[]})
    await expect(inspectToolbox(file,undefined,[ref,ref])).rejects.toThrow(/Duplicate assembly identity/)
    await writeFile(ref,zipSync({...manifest,'lib/net472/MeterKit.dll':base}))
    await expect(inspectToolbox(file,undefined,[ref])).rejects.toThrow(/common target/)
    await expect(inspectToolbox(file,undefined,['other.dll'])).rejects.toThrow(/related NuGet/)
    const both={...pkg,'lib/net10.0-windows/MeterKit.dll':base}
    await writeFile(file,zipSync(both))
    expect(await inspect()).toMatchObject({names:['StudioTools.AlarmMeter','StudioTools.Meter'],files:[]})
    await writeFile(file,zipSync({...both,'lib/net10.0-windows/Duplicate.dll':base}))
    await expect(inspect()).rejects.toThrow(/Duplicate assembly identity/)
  }finally{await rm(temp,{recursive:true,force:true})}
},60000)

const vendor=process.env.SXCLAW_VENDOR_PACKAGES
it.runIf(!!vendor && process.platform==='win32')('inspects real C1 and DevExpress package structures without installing',async()=>{
  const result=await inspectToolbox(join(vendor!,'c1.win.input.11.0.20262.845.nupkg'),async()=> 'net10.0-windows7.0')
  console.log('ComponentOne',result.names.length,result.names.slice(0,12),result.digest)
  expect(result.server).toBe(true)
  expect(result.missing).toContain('C1.Win.10')
  expect(result.licence).toBe(true)
  expect(result.files).toEqual([])
  await expect(inspectToolbox(join(vendor!,'devexpress.win.design.26.1.7.nupkg'))).rejects.toThrow(/DevExpress.Win/)
},60000)

const suite=process.env.SXCLAW_VENDOR_SUITE
for(const [filename,dependencies,tfms] of [
  ['c1.win.input.11.0.20262.845',['c1.win.11.0.20262.845'],['net462','net10.0-windows7.0']],
  ['devexpress.win.grid.26.1.7',['devexpress.utils.26.1.7','devexpress.win.26.1.7','devexpress.win.navigation.26.1.7'],['net462','net8.0-windows']]
] as const)for(const tfm of tfms)it.runIf(!!suite && process.platform==='win32')('finds controls from '+filename+' on '+tfm,async()=>{
  const local=(id:string)=>join(suite!,id+'.nupkg')
  const result=await inspectToolbox(local(filename),async()=>tfm,dependencies.map(local))
  console.log(filename,tfm,result.names.length,result.names,result.digest)
  expect(result.framework).toBe(tfm)
  if(tfm!=='net462')expect(result.server).toBe(true)
  expect(result.files).toEqual([])
  expect(result.licence).toBe(true)
  if(!filename.startsWith('c1.'))expect(result.names).toContain('DevExpress.XtraEditors.SimpleButton')
  expect(result.names).toContain(filename.startsWith('c1.')?'C1.Win.Input.C1Button':'DevExpress.XtraGrid.GridControl')
},60000)

const localUi=process.env.SXCLAW_UI_PACKAGE
for(const target of ['net48','net8.0-windows7.0','net10.0-windows7.0']){
  it.runIf(!!localUi&&process.platform==='win32')('can reimport all SXCLAW UI controls from '+target,async()=>{
    const result=await inspectToolbox(localUi!,async()=>target)
    expect(result.names).toEqual(['Alert', 'Arc', 'Avatar', 'Badge', 'Banner', 'Bars', 'Button', 'Calendar', 'Card', 'Checklist', 'Choice', 'ColorPicker', 'Date', 'Divider', 'Donut', 'GradientPanel', 'Grid', 'Heatmap', 'Inspector', 'List', 'Marquee', 'Mask', 'Memo', 'Meter', 'Number', 'Pager', 'Pivot', 'Pulse', 'Range', 'Rating', 'ReportDesigner', 'ReportGrid', 'Ring', 'Scheduler', 'Search', 'Segments', 'Select', 'Sheet', 'Skeleton', 'Slider', 'Spinner', 'Steps', 'Switch', 'Timeline', 'Tree', 'Trend'].map(t=>'SXCLAW.UI.Sx'+t))
    expect(result.licence).toBe(false)
    expect(result.server).toBe(false)
    expect(result.files).toEqual([])
  },30000)
}
