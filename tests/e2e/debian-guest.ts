import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'

// Explicit opt-in for an isolated, disposable Debian guest. No discovery,
// real accounts or default keys. The VM console supplies the host key.
export function debianGuest(identity:string,profile:string,folder:string,port:string) {
  if (!/^sxlab-[a-f0-9-]{36}$/.test(folder) || port!=='53224') throw Error('Invalid QA guest configuration.')
  const host='tester@127.0.0.1'
  const flags=['-F','none','-i',identity,'-o','BatchMode=yes','-o','IdentitiesOnly=yes',
    '-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+join(profile,'ssh_known_hosts').replace(/\\/g,'/')]
  const opts={windowsHide:true,timeout:45000,encoding:'utf8'} as const
  const command=async (line:string)=>(await promisify(execFile)('ssh',[...flags,'-p',port,host,line],opts)).stdout.trim()
  return {
    async prepare(source:string){
      const version=await command('mkdir '+folder+' && uname -sm && cat /etc/debian_version && command -v codium-server')
      if(!version.startsWith('Linux x86_64'))throw Error('The lab requires a Linux x64 guest.')
      await promisify(execFile)('scp',[...flags,'-P',port,join(source,'price.js'),join(source,'orders.js'),host+':'+folder+'/'],opts)
      return version
    },
    read:(name:'events.log'|'result.txt')=>command('cat '+folder+'/'+name).catch(()=>''),
    reset:()=>command('echo waiting > '+folder+'/result.txt')
  }
}
