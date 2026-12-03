import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { windowsTaskJobPath } from './windows-task-job'

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }

describe.skipIf(process.platform !== 'win32')('Windows task job containment', () => {
  it.each(['input closes', 'owner is killed'])('forwards stdio protocol bytes and kills descendants when %s', async (ending) => {
    const owner = windowsTaskJobPath()
    expect(owner).not.toBeNull()
    const program = `const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{stdio:'ignore'});console.log('CHILD:'+child.pid);process.stdin.on('data',data=>console.log('BYTES:'+data.toString('hex')));setInterval(()=>{},1000);`
    const child = spawn(owner!, ['--stdio-argv', process.execPath, '-e', program], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const closed = once(child, 'close')
    let output = ''
    child.stdout.on('data', chunk => { output += String(chunk) })
    let pid = 0
    try {
      await expect.poll(() => { pid = Number(/CHILD:(\d+)/.exec(output)?.[1] ?? 0); return pid }, { timeout: 10_000 }).toBeGreaterThan(0)
      const bytes = Buffer.from('Content-Length: 4\r\n\r\n€\n')
      child.stdin.write(bytes)
      await expect.poll(() => output, { timeout: 5_000 }).toContain(`BYTES:${bytes.toString('hex')}`)
      if (ending === 'input closes') child.stdin.end()
      else child.kill()
      await closed
      await expect.poll(() => alive(pid), { timeout: 5_000 }).toBe(false)
    } finally {
      child.stdin.destroy()
      if (child.exitCode === null) child.kill()
    }
  }, 30_000)

  it('terminates a child that inherits output while its parent exits during cancellation', async () => {
    const owner = windowsTaskJobPath()
    expect(owner, 'Build the Windows task owner before this real-process test').not.toBeNull()
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-task-job-'))
    const script = join(root, 'spawn.cjs')
    writeFileSync(script, `const {spawn}=require('node:child_process');\nconst child=spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{stdio:['ignore',1,2]});\nconsole.log('CHILD:'+child.pid);\nsetTimeout(()=>process.exit(0),40);\n`)
    let pid = 0
    const child = spawn(owner!, ['--argv', process.execPath, script], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let output = ''
    child.stdout.on('data', chunk => { output += String(chunk); pid = Number(/CHILD:(\d+)/.exec(output)?.[1] ?? 0) })
    try {
      const closed = once(child, 'close')
      await expect.poll(() => pid, { timeout: 10_000 }).toBeGreaterThan(0)
      child.stdin.end()
      await Promise.race([closed, new Promise((_, reject) => setTimeout(() => reject(new Error('Job output pipes did not close')), 10_000).unref())])
      await expect.poll(() => alive(pid), { timeout: 5_000 }).toBe(false)
    } finally {
      child.stdin.destroy()
      if (child.exitCode === null) child.kill()
      rmSync(root, { recursive: true, force: true })
    }
  }, 20_000)

  it('passes literal argv with spaces, quotes and shell metacharacters unchanged', async () => {
    const owner = windowsTaskJobPath()
    expect(owner).not.toBeNull()
    const values = ['space value', 'quote"value', 'trailing\\', 'literal&not-shell', '%NOT_EXPANDED%']
    const child = spawn(owner!, ['--argv', process.execPath, '-e', 'console.log(JSON.stringify(process.argv.slice(1)))', ...values], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let output = ''
    child.stdout.on('data', chunk => { output += String(chunk) })
    const [code] = await once(child, 'close')
    expect(code).toBe(0)
    expect(JSON.parse(output)).toEqual(values)
  })
})
