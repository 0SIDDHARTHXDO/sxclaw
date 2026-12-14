// Run after the offline corpus test. Only install the reviewed declarative
// packages into disposable storage. No editor or publisher scripts are started.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'

const root=resolve(process.argv[2])
const runtime=resolve(process.argv[3])
const profile=mkdtempSync(join(tmpdir(),'sx-extensions-'))
const cli=(args)=>execFileSync(join(runtime,'node.exe'),[join(runtime,'out/server-main.js'),
  '--server-data-dir',profile,...args],{windowsHide:true,encoding:'utf8',timeout:180000,
  env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:tmpdir(),TMP:tmpdir(),USERPROFILE:profile,
    APPDATA:profile,LOCALAPPDATA:profile,HOME:profile}})
try {
  const rows=JSON.parse(readFileSync(join(root,'activation.json'),'utf8')).filter(r=>r.runtimeReviewed)
  const args=[]
  for(const {id,sha256} of rows){
    if(!/^[a-z0-9_-]+\.[a-z0-9_.-]+$/.test(id))throw Error('Invalid ID')
    const file=join(root,id+'.vsix')
    if(createHash('sha256').update(readFileSync(file)).digest('hex')!==sha256)throw Error('Package changed')
    args.push('--install-extension',file)
  }
  try{cli([...args,'--do-not-include-pack-dependencies'])}catch(e){console.log(String(e.stdout).slice(-400))}
  const index=cli(['--list-extensions','--show-versions']).toLowerCase().split(/\r?\n/)
  const builtins=new Map()
  const folder=join(runtime,'extensions')
  for(const name of readdirSync(folder)){
    try{
      const pkg=JSON.parse(readFileSync(join(folder,name,'package.json'),'utf8'))
      builtins.set((pkg.publisher+'.'+pkg.name).toLowerCase(),pkg.version)
    }catch{/* not a bundled extension */}
  }
  const result=rows.map(({id,version})=>({id,version,installed:index.includes(id+'@'+version.toLowerCase()),bundled:builtins.get(id)}))
  writeFileSync(join(root,'runtime.json'),JSON.stringify(result,null,2))
  console.log(result.filter(r=>r.installed).length,'of',rows.length,'registered',result.filter(r=>!r.installed))
  if(!rows.length||result.some(r=>!r.installed && !r.bundled))process.exitCode=1
}finally{rmSync(profile,{force:true,recursive:true,maxRetries:5})}
