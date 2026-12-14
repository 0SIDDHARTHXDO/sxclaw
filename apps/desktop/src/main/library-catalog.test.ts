import {expect,it} from 'vitest'
import {parseGallery,extensionUrl,parsePackages,marketplaceUrl,manifestDetails,validateDesignerForm,validateDesignerProject,vendorDesignerHost} from './library-catalog'
import {desktopLibraryInput} from '@openassist/shared-contracts'

it('filters switch-like package names, version ranges, previews and invalid responses',()=>{
  const sample={id:'Vendor.Controls',version:'12.34.56',description:'Controls',authors:['A','B']}
  const results=parsePackages({data:[sample,{...sample,id:'-option'},{...sample,id:'../local'},{...sample,id:'bad package'},
    {...sample,version:'3.1.0-b1'},{...sample,version:'[1,2)'},{...sample,id:'x;a'},null]})
  expect(results).toEqual([{...sample,authors:'A, B'}])
  expect(()=>parsePackages('bad')).toThrow()
})
it('keeps marketplace searches on the Visual Studio catalog',()=>{
  const query='C++ & forms #1?target=VSCode'
  const url=new URL(marketplaceUrl(query))
  expect(url.origin).toBe('https://marketplace.visualstudio.com')
  expect(url.searchParams.get('term')).toBe(query)
  expect(url.searchParams.getAll('target')).toEqual(['VS'])
})
it('reads display metadata only and ignores entity definitions',()=>{
  const xml='<Identity Publisher="Firm" Version="2.3" Id="Vendor.Controls"/><DisplayName>Design tools</DisplayName>'
  expect(manifestDetails(xml)).toEqual({id:'Vendor.Controls',publisher:'Firm',version:'2.3',title:'Design tools'})
  expect(manifestDetails('<!DOCTYPE sample>'+xml)).toBeUndefined()
  expect(manifestDetails('<Identity Version="1"/>')).toBeUndefined()
})
it('never accepts arbitrary package, executable, source or installer arguments',()=>{
  for(const value of [{action:'review',project:'Demo.csproj',token:'abc',argv:['x']},{action:'installVsix',file:'a.vsix'},{action:'openVendorHost',file:'a.sln'},
    {action:'search',page:0,query:'button',source:'test'},{action:'search',page:-1,query:'app'}]){
    expect(desktopLibraryInput.safeParse(value).success).toBe(false)
  }
})

it('limits marketplace listings to VS and constructs item URLs from IDs only',()=>{
  const entry={publisher:{publisherName:'Acme'},extensionName:'FormTool',installationTargets:[{target:'Microsoft.VisualStudio.Ide'}]}
  const data={results:[{extensions:[entry,{...entry,extensionName:'evil?redirect=bad'},{...entry,installationTargets:[{target:'Microsoft.VisualStudio.Code'}]}],
    resultMetadata:[{metadataType:'ResultCount',metadataItems:[{name:'TotalCount',count:21}]}]}]}
  const page=parseGallery(data,0)
  expect(page.more).toBe(true)
  expect(parseGallery(data,1).more).toBe(false)
  expect(page.extensions.map(e=>e.id)).toEqual(['Acme.FormTool'])
  expect(extensionUrl('Acme.FormTool')).toBe('https://marketplace.visualstudio.com/items?itemName=Acme.FormTool')
  expect(()=>extensionUrl('evil.example/path')).toThrow()
})

it.runIf(process.platform==='win32' && process.env.SXCLAW_TEST_INSTALLED_VS==='1')('resolves the installed IDE and confines project handoffs',async()=>{
  const {join}=await import('node:path')
  const {realpath}=await import('node:fs/promises')
  const root=await realpath(process.env.SXCLAW_DESIGN_SAMPLES!)
  expect(await vendorDesignerHost()).toMatch(/devenv\.exe$/iu)
  const project=join(root,'MeterPlus','MeterPlus.csproj')
  await validateDesignerProject(root,project)
  await validateDesignerForm(root,project,join(root,'MeterPlus','AlarmMeter.cs'))
  await expect(validateDesignerForm(root,project,join(root,'StreamLedger','Program.cs'))).rejects.toThrow()
  await expect(validateDesignerForm(root,project,join(root,'MeterPlus','AlarmMeter.Designer.cs'))).rejects.toThrow()
  await expect(validateDesignerForm(root,project,join(root,'MeterPlus','AlarmMeter.vb'))).rejects.toThrow()
  expect(desktopLibraryInput.safeParse({action:'openVendorForm'}).success).toBe(true)
  expect(desktopLibraryInput.safeParse({action:'openVendorForm',file:'override.cs'}).success).toBe(false)
  await expect(validateDesignerProject(join(root,'MeterKit'),join(root,'MeterPlus','MeterPlus.csproj'))).rejects.toThrow()
  await expect(validateDesignerProject(root,join(root,'MeterPlus','AlarmMeter.cs'))).rejects.toThrow()
  await expect(validateDesignerProject(root,join(root,'MeterPlus','MeterPlus.csproj:other.sln'))).rejects.toThrow()
})

it.runIf(process.platform==='win32')('requires toolkit consent, enforces workspace ownership and never replaces code',async()=>{
  const {addSxToolkit}=await import('./library-catalog')
  const {join}=await import('node:path')
  const {tmpdir}=await import('node:os')
  const {realpath,mkdtemp,writeFile,readFile,rm,readdir}=await import('node:fs/promises')
  const root=await realpath(await mkdtemp(join(tmpdir(),'SXToolkit-')))
  const project=join(root,'Invoice.csproj'),target=join(root,'SXCLAW.UI.cs')
  try{
    await writeFile(project,'<Project/>')
    const approve=async (file:string)=>{expect(file).toBe(target);return true}
    expect(await addSxToolkit(root,project,()=>true,async()=>false)).toBe('Cancelled.')
    let owns=true
    await expect(addSxToolkit(root,project,()=>owns,async()=>{owns=false;return true})).rejects.toThrow(/changed/)
    expect(await readdir(root)).toEqual(['Invoice.csproj'])
    expect(await addSxToolkit(root,project,()=>true,approve)).toContain('Added')
    expect(await readFile(target,'utf8')).toContain('MIT License')
    expect(await addSxToolkit(root,project,()=>true,approve)).toContain('already')
    await writeFile(target,'user edits')
    await expect(addSxToolkit(root,project,()=>true,approve)).rejects.toThrow(/overwritten/)
    expect(await readFile(target,'utf8')).toBe('user edits')
    expect(desktopLibraryInput.safeParse({action:'addSxToolkit',project:target}).success).toBe(false)
  }finally{await rm(root,{recursive:true,force:true})}
})
