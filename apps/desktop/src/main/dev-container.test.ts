import { mkdtempSync,mkdirSync,writeFileSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect,it } from 'vitest'
import { bindContainerContext,containerExecArgs } from './remote-runtime'
import { containerDetails,devContainerConfig,devContainerCli,upDevContainer } from './dev-container'

it('accepts only a successful container id and ignores untrusted build text',()=>{
  const id='af43e6d095ab'.repeat(5)
  expect(containerDetails('progress\n'+JSON.stringify({outcome:'success',containerId:id})+'\n')).toEqual({target:id})
  const bound={target:id,kind:'docker' as const}
  bindContainerContext(bound,containerDetails(JSON.stringify({outcome:'success',containerId:id,
    remoteUser:'developer',remoteWorkspaceFolder:'/workspaces/a project'})))
  expect(containerExecArgs(bound,false,['python3'])).toEqual(['exec','-i','--user','developer',
    '--workdir','/workspaces/a project',id,'python3'])
  expect(containerExecArgs({...bound},true,['/bin/sh'])).toEqual(['exec','-it',id,'/bin/sh'])
  expect(()=>bindContainerContext(bound,{user:'--root'})).toThrow()
  expect(()=>bindContainerContext(bound,{folder:'/workspaces/../../etc'})).toThrow()
  for(const value of ['--help','app;pwd','../../docker',id+'\n',id+'x']){
    expect(()=>containerDetails(JSON.stringify({outcome:'success',containerId:value}))).toThrow()
  }
  expect(()=>containerDetails(JSON.stringify({outcome:'error',containerId:id}))).toThrow()
})

it('does not run a project-local CLI or start a container after losing trust',async()=>{
  const root=mkdtempSync(join(tmpdir(),'sx-dev-container-'))
  try{
    expect(devContainerConfig(root)).toBeUndefined()
    mkdirSync(join(root,'.devcontainer'))
    writeFileSync(join(root,'.devcontainer','devcontainer.json'),'{}')
    writeFileSync(join(root,'devcontainer'),'')
    writeFileSync(join(root,'node.exe'),'')
    expect(devContainerConfig(root)).toBe('.devcontainer/devcontainer.json')
    expect(()=>devContainerCli(root,{PATH:root})).toThrow(/Install Node/)
    await expect(upDevContainer(root,'.devcontainer/devcontainer.json',()=>false)).rejects.toThrow(/changed/)
  }finally{rmSync(root,{recursive:true,force:true})}
})
