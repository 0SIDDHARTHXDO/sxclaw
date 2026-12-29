import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { guestExec, linuxExec, type ExecSpec, type RemoteTarget } from './remote-runtime'
import { sshFiles } from './ssh-files'

// Opt-in. The WSL distro and both engines must already have the test image.
const distribution = process.env.SXCLAW_TEST_WSL
function run(spec: ExecSpec) {
  return execFileSync(spec.client, spec.args, { encoding: 'utf8', timeout: 30000, windowsHide: true }).trim()
}

it.runIf(process.platform === 'win32' && !!distribution).each(['wsl', 'docker', 'podman'] as const)(
  'creates, edits, runs and reconnects to a Python project over %s', async kind => {
    const id = 'sxlab-' + randomUUID()
    const target: RemoteTarget = kind === 'wsl' ? { kind, target: distribution! } : { kind, distribution, target: id }
    const sessionId = randomUUID()
    const folder = [id]
    const path = [...folder, 'orders.py']
    const exec = (...args: string[]) => run(guestExec(target, args))
    const engine = (...args: string[]) => run(linuxExec(distribution!, [kind, ...args]))
    let created = false
    if (kind !== 'wsl') engine('run','--pull=never','--network=none','--name',id,'-d',
      'docker.io/library/python:3.12-alpine','sleep','240')
    try {
      const dir = await sshFiles(target,{sessionId,path:folder,create:'folder'},'',()=>true)
      expect(dir).toMatchObject({kind:'folder'})
      created = true
      const file = await sshFiles(target,{sessionId,path,create:'file'},'',()=>true)
      if (file.kind !== 'file') throw Error(JSON.stringify(file))
      const text = 'def total(items):\n    return sum(qty * price for qty, price in items)\nprint(total([(3, 8), (2, 9)]))\n'
      const save = {text,sha:file.sha}
      expect(await sshFiles(target,{sessionId,path,save},'',()=>true)).toMatchObject({kind:'file',text})
      expect(await sshFiles(target,{sessionId,path,save},'',()=>true)).toMatchObject({kind:'error',message:expect.stringContaining('changed')})
      expect(await sshFiles(target,{sessionId,path},'',()=>false)).toMatchObject({kind:'error'})
      expect(await sshFiles({...target},{sessionId:randomUUID(),path},'',()=>true)).toMatchObject({kind:'file',text})
      expect(exec('python3','-I','-c','from pathlib import Path; import runpy; runpy.run_path(str(Path.home() / "' + id + '" / "orders.py"))')).toBe('42')
    } finally {
      if (kind !== 'wsl') engine('rm','-f',id)
      else if (created) exec('python3','-I','-c','from pathlib import Path; d=Path.home() / "' + id + '"; (d/"orders.py").unlink(missing_ok=True); d.rmdir()')
    }
  }, 120000)
