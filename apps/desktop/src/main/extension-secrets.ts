import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

type Vault = { encryptString(text: string): Buffer; decryptString(bytes: Buffer): string }
const queues = new Map<string, Promise<void>>()
const MAX_BYTES = 4 * 1024 * 1024

// Only the local, trusted workbench gets this provider. Store opaque publisher
// values separately from SXCLAW auth, scoped to one desktop profile and account.
export function extensionSecrets(root: string, account: string, vault: Vault) {
  const owner = createHash('sha256').update(account).digest('hex')
  const file = join(root, owner + '.bin')
  async function access(op: unknown, key: unknown, value: unknown, current: () => boolean) {
    if (!current()) throw Error('The extension session ended.')
    if (op !== 'keys' && op !== 'get' && op !== 'set' && op !== 'delete') throw Error('Invalid storage operation.')
    if (op !== 'keys' && (typeof key !== 'string' || !key || key.length > 8192)) throw Error('Invalid storage key.')
    const bytes = await readFile(file).catch((e:NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e
      return null
    })
    const secrets = new Map<string,string>()
    if (bytes) {
      const saved = JSON.parse(vault.decryptString(bytes))
      if (saved.owner !== owner || !Array.isArray(saved.values)) throw Error('Invalid account storage.')
      for (const item of saved.values) {
        if (!Array.isArray(item) || typeof item[0] !== 'string' || typeof item[1] !== 'string') throw Error('Invalid account data.')
        secrets.set(item[0], item[1])
      }
    }
    if (!current()) throw Error('The extension session ended.')
    if (op === 'keys') return [...secrets.keys()]
    if (typeof key !== 'string') throw Error('Invalid storage key.')
    if (op === 'get') return secrets.get(key)
    if (op === 'delete') {
      if (!secrets.delete(key)) return
    } else {
      if (typeof value !== 'string' || value.length > MAX_BYTES) throw Error('Invalid extension storage value.')
      secrets.set(key,value)
    }
    const json = JSON.stringify({owner,values:[...secrets]})
    if (Buffer.byteLength(json) > MAX_BYTES) throw Error('Extension account storage is full.')
    const encrypted = vault.encryptString(json)
    await mkdir(root,{recursive:true,mode:0o700})
    const temp = file + '.' + randomUUID()
    try {
      await writeFile(temp,encrypted,{flag:'wx',mode:0o600})
      if (!current()) throw Error('The extension session ended.')
      await rename(temp,file)
    } finally {
      await rm(temp,{force:true}).catch(()=>undefined)
    }
  }
  return (op:unknown, key:unknown, value:unknown, current:()=>boolean) => {
    const run = (queues.get(file) ?? Promise.resolve()).then(()=>access(op,key,value,current))
    const done = run.then(()=>{},()=>{})
    queues.set(file,done)
    void done.then(()=>{ if (queues.get(file) === done) queues.delete(file) })
    return run
  }
}
