import {mkdtemp,writeFile,mkdir,cp,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'

export async function fixture() {
  await mkdir(resolve(".local/astra-phase1"),{recursive:true})
  const root=await mkdtemp(join(tmpdir(),'astra-pair-'))
  await cp(resolve('packages/computer-use/src'),join(root,'src'),{recursive:true})
  await cp(resolve('.local/qa-lsp-phase1/node_modules'),join(root,'node_modules'),{recursive:true})
  await mkdir(join(root,'orders'))
  const put=(p,s)=>writeFile(join(root,p),s)
  await put('tsconfig.json',JSON.stringify({compilerOptions:{strict:true,module:'commonjs',target:'es2022',skipLibCheck:true},include:['**/*.ts']}))
  await put('package.json',JSON.stringify({name:'astra-bench',private:true}))
  await put('core.ts','export function quote(n: number) { return 3 * n }\n')
  await put('probe.ts',"import { quote } from './core'\nexport const fee = quote(42)\nconst format = fee.toFixed(2)\nconst wrong: string = 42\n")
  for(let i=0;i<320;i+=32) await Promise.all(Array.from({length:32},(_,j)=>
    put('orders/order'+(i+j)+'.ts',"import { quote } from '../core'\nexport const total = quote("+(i+j)+")\n")))
  return root
}

async function measure(executable, index) {
  const root=await fixture()
  const work=await mkdtemp(join(tmpdir(),'astra-code-run-'))
  const report=join(work,'result.json')
  const user=join(work,'user')
  await mkdir(join(user,'User'),{recursive:true})
  await writeFile(join(user,'User/settings.json'),JSON.stringify({
    'workbench.startupEditor':'none','workbench.editor.enablePreview':false,'telemetry.telemetryLevel':'off','update.mode':'none',
    'js/ts.tsserver.useSyntaxServer':'never','typescript.tsserver.useSyntaxServer':'never',
    'extensions.autoUpdate':false,'extensions.autoCheckUpdates':false,'chat.disableAIFeatures':true,
    'typescript.tsdk':join(root,'node_modules/typescript/lib'),'js/ts.tsdk.path':join(root,'node_modules/typescript/lib')
  }))
  console.log('VS Code',index,root,work)
  const env={...process.env,ASTRA_MEASURE_ROOT:root,ASTRA_MEASURE_JSON:report}
  delete env.ELECTRON_RUN_AS_NODE
  const started=Date.now()
  const child=spawn(executable,['--new-window','--disable-workspace-trust','--skip-welcome','--skip-release-notes',
    '--user-data-dir='+user,'--extensions-dir='+join(work,'extensions'),'--extensionDevelopmentPath='+resolve('scripts/astra-bench/vscode'),root],
    {env,stdio:'ignore',windowsHide:true})
  for(let i=0;i<480;i++) {
    const data=await readFile(report,'utf8').then(JSON.parse).catch(()=>null)
    if(data) {
      if(data.error) throw Error(data.error)
      console.log(JSON.stringify(data))
      const destination=resolve(process.env.ASTRA_MEASUREMENTS || '.local/astra-phase1')
      await mkdir(destination,{recursive:true})
      await writeFile(join(destination,'code-'+index+'.json'),JSON.stringify({...data,totalMs:Date.now()-started},null,2))
      for(let j=0;j<80 && child.exitCode===null;j++)await sleep(200)
      if(child.exitCode===0){
        const {rm}=await import('node:fs/promises')
        for(const path of [root,work]) await rm(path,{recursive:true,force:true,maxRetries:22,retryDelay:175})
      }
      return
    }
    await sleep(250)
  }
  if(child.exitCode===null)child.kill()
  throw Error('No VS Code response. Check the isolated development host.')
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  for (let i=1;i<=Number(process.argv[2]||1);i++) await measure(resolve(process.env.ASTRA_CODE_PATH||'.local/astra-phase1/vscode/Code.exe'),i)
}
