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
const standard = { name: 'android-sdk-license', text: 'Fixture terms only, never a real licence.' }
const preview = { name: 'android-sdk-preview-license', text: 'Fixture preview.' }
const vendor = { name: 'vendor-sdk-license', text: 'Fixture vendor.' }
async function fixture(terms = [standard]) {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-license-fixture-')); roots.push(root)
  const script = join(root, 'manager.cjs')
  await writeFile(script, `
    const fs = require('fs')
    const rl = require('readline').createInterface({ input: process.stdin })
    const terms = ${JSON.stringify(terms)}
    let index = -1
    process.stdout.write('Review licenses that have not been accepted (y/N)?')
    rl.on('line', line => {
      if (index < 0) {
        if (line !== 'y') process.exit(2)
        fs.writeFileSync('answer', '')
      } else fs.appendFileSync('answer', line)
      const term = terms[++index]
      if (!term) process.exit(0)
      process.stdout.write('\\n' + (index + 1) + '/' + terms.length + ': License ' + term.name + ':\\n---------\\n' + term.text + '\\n---------\\nAccept? (y/N):')
    })
  `)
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
    const license = { id: 'a'.repeat(64), ...standard }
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
  it('reviews only stable SDK terms and declines both unrelated prompts on replay, regardless of order', async () => {
    const first = await fixture([preview, vendor, standard])
    const second = await fixture([vendor, standard, preview])
    const install = vi.fn(async () => ({ stdout: 'done', stderr: '', exitCode: 0 }))
    const service = new AndroidSdkService({
      sdkmanagerPath: first.file, run: install, install, scopeKey: () => 'owner/project',
      authorizeInstall: async () => 'decision',
      reviewLicenses: async (signal, assertCurrent) => runAndroidLicenseReview({ ...first, signal, assertCurrent }),
      acceptLicenses: async (accepted, signal, assertCurrent, declined) => {
        await runAndroidLicenseReview({ ...second, signal, assertCurrent, accepted, declined })
      }
    })
    const plan = await service.reviewPlan(['platform-tools', 'platforms;android-35', 'build-tools;34.0.0'])
    expect(plan.licenseReview).toEqual([expect.objectContaining(standard)])
    expect(await readFile(join(first.root, 'answer'), 'utf8')).toBe('nnn')
    await service.install(plan.id, true, [plan.licenseReview![0]!.id])
    expect(await readFile(join(second.root, 'answer'), 'utf8')).toBe('nyn')
    expect(install).toHaveBeenCalledTimes(1)
  })
  it.each([
    ['new', [vendor, standard]],
    ['changed standard', [preview, { ...standard, text: 'Revised' }]],
    ['changed unrelated', [{ ...preview, text: 'Revised' }, standard]]
  ] as const)('stops on %s terms instead of extending a previous decision', async (_, terms) => {
    const reviewed = await runAndroidLicenseReview(await fixture([preview, standard]))
    const f = await fixture([...terms])
    await expect(runAndroidLicenseReview({ ...f, accepted: reviewed.slice(1), declined: reviewed.slice(0, 1) }))
      .rejects.toMatchObject({ code: 'E-ANDROID-LICENSE-CHANGED' })
    expect(await readFile(join(f.root, 'answer'), 'utf8')).not.toContain('y')
  })
})
