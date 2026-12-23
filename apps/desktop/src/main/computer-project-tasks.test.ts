import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { CodeTaskService } from './code-task-service'
import { computerProjectTasks } from './computer-project-tasks'

it('requires approval and the original trusted workspace, then returns the real build result', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-managed-build-'))
  let trusted = true
  const service = new CodeTaskService({getWorkspaceRoot: () => root, getWorkspaceTrust: () => trusted ? 'trusted' : 'untrusted', onEvent: () => {}})
  const project = computerProjectTasks(root, service, () => trusted)
  const signal = new AbortController().signal
  try {
    await writeFile(join(root, 'package.json'), JSON.stringify({name:'operator-test',scripts:{build:'node compile.cjs',test:'node -e "process.exit(7)"'}}))
    await writeFile(join(root, 'compile.cjs'), "require('node:fs').writeFileSync('built.txt','verified output')")
    const list = await project.list()
    const build = list.find(task => /build/i.test(task.label))!
    const test = list.find(task => /test/i.test(task.label))!
    expect(build.command).toContain('build')
    await expect(project.run('unknown', async () => true, signal)).rejects.toThrow('Choose')
    await expect(project.run(build.id, async () => false, signal)).rejects.toThrow('declined')
    await expect(readFile(join(root, 'built.txt'))).rejects.toThrow()
    await expect(project.run(build.id, async () => { trusted = false; return true }, signal)).rejects.toThrow('original project')
    trusted = true
    const approve = vi.fn(async () => true)
    expect((await project.run(build.id, approve, signal)).passed).toBe(true)
    expect(approve).toHaveBeenCalledWith(expect.stringContaining(build.command))
    expect(await readFile(join(root, 'built.txt'), 'utf8')).toBe('verified output')
    approve.mockClear()
    const failure = await project.run(test.id, approve, signal, true)
    expect(failure.passed).toBe(false)
    expect(failure.result).toContain('Exit code: 7')
    expect(approve).toHaveBeenCalledTimes(2)
    expect(failure.result.match(/Exit code: 7/g)).toHaveLength(2)
    expect(failure.result).toContain('Second run')
  } finally {
    await service.shutdown()
    await rm(root, {recursive:true,force:true})
  }
}, 60000)
