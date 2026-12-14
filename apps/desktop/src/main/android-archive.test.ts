import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { zipSync } from 'fflate'
import { androidArchiveSchema } from '@openassist/shared-contracts'
import { inspectAndroidArchive } from './android-archive'

async function inspect(data: Uint8Array) {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-zip-'))
  try {
    const path = join(root, 'bundle.aab')
    await writeFile(path, data)
    const fd = await open(path, 'r')
    try { return androidArchiveSchema.parse(await inspectAndroidArchive(fd, data.length)) }
    finally { await fd.close() }
  } finally { await rm(root, { recursive: true, force: true }) }
}

describe('Android directory analysis', () => {
  it('accounts for split modules and returns only the 20 largest entries', async () => {
    const entries = Object.fromEntries(Array.from({length:30}, (_,i) => ['base/assets/f'+i, new Uint8Array(i)]))
    const file = zipSync({
      ...entries,
      'base/dex/classes.dex': new Uint8Array(200),
      'feature/dex/classes2.dex': new Uint8Array(50),
      'base/lib/x86_64/libexample.so': new Uint8Array(123),
      'feature/manifest/AndroidManifest.xml': new Uint8Array(93),
      'base/resources.pb': new Uint8Array(99)
    }, {level:0})
    const data = await inspect(file)
    if (!data.ok) throw Error(data.reason)
    expect(data.entries).toBe(35)
    expect(data.groups.find(g => g.label === 'DEX bytecode')).toEqual({label:'DEX bytecode',count:2,compressed:250,expanded:250})
    expect(data.groups.map(g => g.label)).toEqual(['Assets','DEX bytecode','Native libraries','Resources','Manifests'])
    expect(data.largest).toHaveLength(20)
    expect(data.largest[0]?.label).toBe('base/dex/classes.dex')
  })
  it('bounds malformed, truncated and unsupported directories', async () => {
    const one = zipSync({ 'classes.dex': new Uint8Array(75) })
    expect((await inspect(one.slice(0,-1))).ok).toBe(false)
    const bad = Buffer.from(one)
    bad.writeUInt32LE(0xfffffff0, bad.length - 6)
    expect((await inspect(bad)).ok).toBe(false)
    const wide = Buffer.from(one)
    wide.writeUInt16LE(0xffff, wide.length - 12)
    expect((await inspect(wide)).ok).toBe(false)
    const broken = Buffer.from(one)
    broken.writeUInt16LE(65535,broken.readUInt32LE(broken.length - 6)+28)
    expect((await inspect(broken)).ok).toBe(false)
  })
})
