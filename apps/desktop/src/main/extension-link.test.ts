import {it,expect} from 'vitest'
import {extensionLink} from './extension-link'
import {bindSshIdentity,sshIdentityArgs} from './ssh-session-identity'
import {sshCommand} from './ssh-files'
import {terminalTargetSchema} from '@openassist/shared-contracts'

it('permits review only for browser HTTPS links with no embedded credentials',()=>{
  const url='https://example.org/device?request=sample#start'
  expect(extensionLink(url)?.href).toBe(url)
  for(const invalid of ['file:///tmp','javascript:void(0)','https://test@example.org','https://localhost/',
    'https://[::1]/','https://127.1/','https://0x7f000001/','https://example.org:8443/',
    'https://internal.lan','https://example.org/\n','bad url']){
    expect(extensionLink(invalid)).toBeNull()
  }
})

it('uses only a native-picked identity, scoped to a single SSH session',()=>{
  const session={kind:'ssh',target:'tester@example.org',chooseKey:true}
  const key='C:/QA lab/identity'
  expect(terminalTargetSchema.safeParse({...session,key}).success).toBe(false)
  expect(()=>sshIdentityArgs(session)).toThrow('Reconnect')
  bindSshIdentity(session,key)
  expect(sshIdentityArgs(session)).toEqual(['-o','IdentitiesOnly=yes','-i',key])
  expect(sshCommand(session,'known').args).toContain(key)
  expect(JSON.stringify(session)).not.toContain(key)
  expect(()=>sshIdentityArgs({...session})).toThrow('Reconnect')
  expect(sshIdentityArgs({})).toEqual([])
})
