import {it,expect} from 'vitest'
import {mkdtemp,writeFile,copyFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import {startControl} from './live-controls'

// Opt in only with a trusted local vendor assembly. The test runs its constructors.
const library=process.env.SXCLAW_TEST_GUNA48
it.runIf(process.platform==='win32'&&!!library)('loads each declared Guna UI2 Framework designer and requests its action list',async()=>{
  const root=await mkdtemp(join(tmpdir(),'sx-toolbox-'))
  try{
    await copyFile(library!,join(root,'Guna.UI2.dll'))
    // Enumerate controls from the supplied version rather than assuming a fixed catalog.
    await writeFile(join(root,'Gallery.cs'),`using System;
using System.Windows.Forms;
using System.ComponentModel;
using System.Linq;

public sealed class Gallery : Form {
    static Type[] ControlsToInspect() {
        return typeof(Guna.UI2.WinForms.Guna2Button).Assembly.GetExportedTypes()
            .Where(t=>t.Namespace=="Guna.UI2.WinForms" && typeof(Control).IsAssignableFrom(t)
                && !t.IsAbstract && !t.ContainsGenericParameters && t.GetConstructor(Type.EmptyTypes)!=null
                && t.IsDefined(typeof(DesignerAttribute),false))
            .OrderBy(t=>t.Name).ToArray();
    }
    public Gallery() {
        foreach(var t in ControlsToInspect()) {
            var c=(Control)Activator.CreateInstance(t);
            c.Name=t.Name;
            Controls.Add(c);
        }
    }
    public static void Main() {
        foreach(var t in ControlsToInspect())Console.WriteLine(t.Name);
    }
}`)
    const compiler=join(process.env.SystemRoot!,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
    const run=promisify(execFile)
    const opts={cwd:root,windowsHide:true,timeout:30000}
    await run(compiler,['/nologo','/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/r:Guna.UI2.dll','Gallery.cs'],opts)
    const file=join(root,'Gallery.exe')
    const names=(await run(file,[],opts)).stdout.trim().split(/\r?\n/)
    expect(names).toContain('Guna2Button')
    const host=await startControl({task:'dotnet:designer:WinForms:0000000000000000',type:'Gallery',cwd:root,
      env:{...process.env} as Record<string,string>,dotnet:null,dll:file,owned:()=>true})
    try{
      await host.request()
      for(const name of names){
        await host.request('target|'+Buffer.from(name).toString('base64'))
        const view=await host.request('designer')
        const [,png,properties,menu]=view.split('|')
        const fields=properties!.split(';').map(p=>Buffer.from(p.split(':')[0]!,'base64').toString())
          .filter(p=>p.startsWith('Designer / '))
        const field=fields.find(f=>f.endsWith('/ IndicateFocus')||f.endsWith('/ Animated')||f.endsWith('/ Checked')||
          f.endsWith('/ AutoRoundedCorners')||f.endsWith('/ UseTransparentBackground'))
        expect(field,name).toBeDefined()
        const encode=(s:string)=>Buffer.from(s).toString('base64')
        const read=(msg:string)=>{
          const pair=msg.split('|')[2]!.split(';').find(p=>p.startsWith(encode(field!)+':'))
          return Buffer.from(pair!.split(':')[1]!,'base64').toString()
        }
        const set=async(value:string)=>read(await host.request('set|'+encode(field!)+'|'+encode(value)))
        const original=read(view)
        expect(['True','False']).toContain(original)
        const fresh=original==='True'?'False':'True'
        expect(await set(fresh),name+' edit').toBe(fresh)
        expect(await set(original),name+' restore').toBe(original)
        console.log(name,menu?.split(':')[0],fields.length,field,original,'->',fresh,'->',original)
        expect.soft(png,name).toMatch(/^iVBOR/)
        expect.soft(menu,name).toMatch(/^loaded:/)
        expect.soft(fields.length,name).toBeGreaterThan(0)
      }
    }finally{host.close()}
  }finally{await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:250})}
},150000)
