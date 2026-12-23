import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installPythonProjectTool } from './python-project-tool'
import { spawnTool } from './android-process'
import { PORTABLE_TOOL_MANIFEST } from './project-setup-manifest'

vi.mock('./android-process', () => ({ spawnTool: vi.fn() }))
const roots: string[] = []
afterEach(async () => { vi.mocked(spawnTool).mockReset(); for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-python-install-')); roots.push(root)
  return { archive: join(root, 'verified-installer.exe'), destination: join(root, 'python'), entry: PORTABLE_TOOL_MANIFEST.find(entry => entry.tool === 'python')!, scratch: root, signal: new AbortController().signal, assertApproved: vi.fn(async () => {}) }
}

describe('Python official per-user installer policy', () => {
  it.runIf(process.platform === 'win32')('refuses an existing registered Python without executing the installer', async () => {
    const f = await fixture()
    vi.mocked(spawnTool).mockResolvedValue({ stdout: 'registered Python', stderr: '', exitCode: 0 })
    await expect(installPythonProjectTool(f)).rejects.toThrow('already registered')
    expect(vi.mocked(spawnTool).mock.calls.some(call => call[0] === f.archive)).toBe(false)
  })
  it.runIf(process.platform === 'win32')('distinguishes an installer timeout from a pending Windows restart', async () => {
    for (const exitCode of [null, 3010]) {
      const f = await fixture()
      vi.mocked(spawnTool).mockImplementation(async (executable, args, timeout) => {
        if (args[0] === 'query') return { stdout: '', stderr: '', exitCode: 1 }
        expect(executable).toBe(f.archive)
        expect(timeout).toBe(900_000)
        return { stdout: '', stderr: '', exitCode }
      })
      await expect(installPythonProjectTool(f)).rejects.toThrow(exitCode === null ? /15 minutes/ : /restart/i)
    }
  })

  it.runIf(process.platform === 'win32')('disables global changes and checks version, pip and a real venv path', async () => {
    const f = await fixture()
    vi.mocked(spawnTool).mockImplementation(async (file, args) => {
      if (args[0] === 'query') return { stdout: '', stderr: '', exitCode: 1 }
      if (file === f.archive) {
        await mkdir(f.destination)
        await writeFile(join(f.destination, 'python.exe'), 'fixture native file')
        return { stdout: '', stderr: '', exitCode: 0 }
      }
      if (args.includes('venv')) { await mkdir(join(f.scratch, 'venv-probe/Scripts'), { recursive: true }); await writeFile(join(f.scratch, 'venv-probe/Scripts/python.exe'), 'fixture'); }
      return { stdout: args.includes('pip') ? 'pip 26.0 from approved installation' : args.includes('venv') ? '' : `Python ${f.entry.version}`, stderr: '', exitCode: 0 }
    })
    expect(await installPythonProjectTool(f)).toMatchObject({ tool: 'python', version: f.entry.version })
    const install = vi.mocked(spawnTool).mock.calls.find(call => call[0] === f.archive)!
    expect(install[1]).toEqual(expect.arrayContaining(['InstallAllUsers=0', 'PrependPath=0', 'AppendPath=0', 'Include_launcher=0', 'AssociateFiles=0', 'Shortcuts=0', 'Include_pip=1']))
    const probes = vi.mocked(spawnTool).mock.calls.filter(call => call[0] === join(f.destination, 'python.exe'))
    expect(probes).toHaveLength(3)
    expect(probes.every(call => call[1][0] === '-I' && call[5] === f.scratch)).toBe(true)
  })
})
