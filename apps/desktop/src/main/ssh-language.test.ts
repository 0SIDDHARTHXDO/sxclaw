import { it, expect, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { remoteLanguageInputSchema } from '@openassist/shared-contracts'
import { SshLanguages, remoteDestination } from './ssh-language'
import { sshFailure } from './ssh-files'

// Use the same document fixture in the stdio and authenticated SSH runs.
vi.mock('./ssh-files',async (original)=> {
  const {sshCommand,sshFailure} = await original<typeof import('./ssh-files')>()
  return {
    sshFailure,
    sshCommand:()=>{
      if (process.env.SXCLAW_TS_PORT) {
        const root = process.env.SXCLAW_TS_ROOT!
        const command = sshCommand({target:'tester@127.0.0.1',port:Number(process.env.SXCLAW_TS_PORT)},join(root,'known_hosts'))
        command.args.unshift('-i',join(root,'identity'),'-o','IdentitiesOnly=yes','-o','IdentityAgent=none')
        return command
      }
      // OpenSSH consumes the last argument as its remote command. For a local
      // stdio run verify that argument, then give the CLI only its own flags.
      const launch = [
        "if (process.argv.pop() !== 'exec typescript-language-server --stdio') process.exit(2)",
        "import(require('node:url').pathToFileURL(process.argv[1]).href)"
      ].join('\n')
      return {client:process.execPath,args:['-e',launch,process.env.SXCLAW_TS_SERVER!, '--stdio']}
    },
    sshFiles:async()=>({kind:'file',text:'const invalid: number = "oops";',uri:pathToFileURL(join(process.env.SXCLAW_TS_ROOT!,'test.ts')).href})
  }
})

it('distinguishes SSH transport failures without echoing key paths or server output',()=>{
  const badKey = sshFailure('Load key "private-location": bad permissions\nPermission denied (publickey).')
  expect(badKey).toContain('private key permissions')
  expect(badKey).not.toContain('private-location')
  expect(sshFailure('Host key verification failed.')).toContain('host key')
  expect(sshFailure('Permission denied (publickey).')).toContain('authentication')
  expect(sshFailure('ssh: connect to host fixture port 22: Connection refused')).toContain('network')
  expect(sshFailure('sh: clangd: not found')).toBeUndefined()
})

it('rejects extra commands, path traversal, invalid positions, and oversized drafts', () => {
  const base = {sessionId:randomUUID(),handle:randomUUID()}
  expect(remoteLanguageInputSchema.safeParse({...base,action:'start',path:['source','test.ts']}).success).toBe(true)
  for (const input of [
    {action:'start',path:['..','other.ts']},
    {action:'start',path:['example.ts'],command:'server'},
    {action:'start',path:['a/b.ts']},
    {action:'start',path:[]},
    {action:'hover',position:{line:-1,character:1}},
    {action:'change',text:'x'.repeat(524289),version:2}
  ]) {
    expect(remoteLanguageInputSchema.safeParse({...base,...input}).success).toBe(false)
  }
})

it('refuses unsupported languages and closed sessions before contacting SSH', async () => {
  const service = new SshLanguages()
  const request = {sessionId:randomUUID(), handle:randomUUID(),action:'start' as const,path:['photo.png']}
  const call = (active:boolean)=>service.request({target:'tester'},request,'',()=>active)
  expect(await call(false)).toMatchObject({kind:'error',message:'Remote session closed.'})
  expect(await call(true)).toMatchObject({kind:'error',message:expect.stringContaining('No remote language server')})
})

it.runIf(process.env.SXCLAW_TS_SERVER)('runs the TS server, completes remote drafts and drops stale sessions', async () => {
  const service=new SshLanguages()
  const session={handle:randomUUID(),sessionId:randomUUID()}
  type Input=Parameters<typeof service.request>[1]
  const call=(input:Input)=>service.request({target:'tester'},input,'',()=>true)
  try {
    const ready=await call({...session,action:'start',path:['test.ts']})
    expect(ready,JSON.stringify(ready)).toMatchObject({kind:'ready'})
    await expect.poll(async()=>{
      const r=await call({...session,action:'diagnostics'})
      return r.kind==='diagnostics' && r.items.some(i=>i.message.includes('not assignable'))
    },{timeout:12000}).toBe(true)
    const text='const order = {subtotal: 42};\norder.subtotal'
    await call({...session,action:'change',version:2,text})
    const hover=await call({...session,action:'hover',position:{line:1,character:9}})
    expect(hover.kind==='hover' && hover.text).toContain('subtotal')
    const location=await call({...session,action:'definition',position:{line:1,character:9}})
    expect(location).toMatchObject({kind:'definition',position:{line:0}})
    const refs=await call({...session,action:'references',position:{line:1,character:9}})
    expect(refs.kind==='references' && refs.positions.length).toBeGreaterThanOrEqual(2)
    const symbols=await call({...session,action:'symbols'})
    expect(symbols.kind==='symbols' && symbols.items.some(s=>s.name==='order')).toBe(true)
    await call({...session,action:'change',version:3,text:'const order = {subtotal: 42};\norder.'})
    const result=await call({...session,action:'completion',position:{line:1,character:6}})
    expect(result.kind==='completion' && result.labels).toContain('subtotal')
    expect(await call({...session,handle:randomUUID(),action:'diagnostics'})).toMatchObject({kind:'error'})
  } finally { await call({...session,action:'stop'}) }
  expect(await call({...session,action:'diagnostics'})).toMatchObject({kind:'error'})
},40000)

it('offers nested remote definitions only under the same home directory',()=>{
  const target=(to:string)=>remoteDestination('/home/user/src/main.ts',['src','main.ts'],to)
  expect(target('/home/user/lib/a b.ts')).toEqual(['lib','a b.ts'])
  for (const to of ['/home/user2/app.ts','/etc/passwd','/home/user/../x','/home/user/','/home/user/a\\b'])
    expect(target(to)).toBeUndefined()
})
