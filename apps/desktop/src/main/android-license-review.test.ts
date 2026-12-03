import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runAndroidLicenseReview } from './android-license-review'
import { AndroidSdkService } from './android-sdk'

const roots: string[] = []
// A refused review force-stops the fixture's process tree. Windows can retain
// its cwd after close; allow bounded cleanup without ignoring leaked handles.
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 }) }, 60_000)
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-license-fixture-')); roots.push(root)
  const script = join(root, 'manager.cjs')
  await writeFile(script, `const fs=require('fs'),readline=require('readline');let step=0;const rl=readline.createInterface({input:process.stdin});process.stdout.write('1 of 1 SDK package licenses not accepted. Review licenses that have not been accepted (y/N)?');rl.on('line',line=>{if(step++===0){if(line!=='y')process.exit(2);process.stdout.write('\\n1/1: License android-sdk-license:\\n---------------------------------------\\nFixture terms only, never a real licence.\\n---------------------------------------\\nAccept? (y/N):');}else{fs.writeFileSync('answer',line);rl.close();process.exit(0);}});`)
  const file = join(root, process.platform === 'win32' ? 'sdkmanager.cmd' : 'sdkmanager')
  await writeFile(file, process.platform === 'win32' ? `@"${process.execPath}" "${script}"\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${script}"\n`, { mode: 0o755 })
  return { root, file, environment: { SystemRoot: process.env.SystemRoot, PATH: '' }, cwd: root, signal: new AbortController().signal, assertCurrent: () => {} }
}

describe('sdkmanager licence review protocol', () => {
  it('shows actual terms without accepting, then accepts only the identical approved text', async () => {
    const f = await fixture()
    const licenses = await runAndroidLicenseReview(f)
    expect(licenses).toHaveLength(1)
    expect(licenses[0]).toMatchObject({ name: 'android-sdk-license', text: 'Fixture terms only, never a real licence.', id: expect.stringMatching(/^[a-f0-9]{64}$/u) })
    expect(await readFile(join(f.root, 'answer'), 'utf8')).toBe('n')
    expect(await runAndroidLicenseReview({ ...f, accepted: licenses })).toEqual(licenses)
    expect(await readFile(join(f.root, 'answer'), 'utf8')).toBe('y')
  })
  it('refuses unreviewed terms and never answers yes to their acceptance', async () => {
    const f = await fixture()
    await expect(runAndroidLicenseReview({ ...f, accepted: [] })).rejects.toMatchObject({ code: 'E-ANDROID-LICENSE-CHANGED' })
    const answer = await readFile(join(f.root, 'answer'), 'utf8').catch(() => '')
    expect(answer).not.toBe('y')
  })
  it('requires separate exact licence approval before package installation and verifies after install', async () => {
    const license = { id: 'a'.repeat(64), name: 'fixture', text: 'Terms' }
    const install = vi.fn(async () => ({ stdout: 'done', stderr: '', exitCode: 0 }))
    const acceptLicenses = vi.fn(async () => {})
    const verifyInstalled = vi.fn(async () => {})
    const service = new AndroidSdkService({ sdkmanagerPath: '/fixture/sdkmanager', run: install, install, scopeKey: () => 'owner/project', authorizeInstall: async () => 'decision', reviewLicenses: async () => [license], acceptLicenses, verifyInstalled })
    const refused = await service.reviewPlan(['platform-tools'])
    await expect(service.install(refused.id, true)).rejects.toMatchObject({ code: 'E-ANDROID-SDK-LICENSE' })
    expect(install).not.toHaveBeenCalled(); expect(acceptLicenses).not.toHaveBeenCalled()
    const approved = await service.reviewPlan(['platform-tools'])
    await service.install(approved.id, true, [license.id])
    expect(acceptLicenses).toHaveBeenCalledTimes(1)
    expect(install).toHaveBeenCalledTimes(1)
    expect(verifyInstalled).toHaveBeenCalledWith(['platform-tools'], expect.any(AbortSignal))
  })
})
