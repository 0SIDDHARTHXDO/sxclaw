import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { PowerShellDesktopHost } from '../../../packages/computer-use/src/windows-host.ts'

const evidence = path.resolve('docs/implementation/session-ah-titan-evidence/desktop-runtime-01')
fs.mkdirSync(evidence)
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sxclaw-ah-desktop-'))
const receipt = path.join(root, 'action.txt')
const label = `SXCLAW AH fixture ${crypto.randomUUID()}`
const exe = path.join(root, 'TitanFixture.exe')
const compiler = 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe'
const compiled = spawnSync(compiler, ['/nologo', '/target:winexe', '/reference:System.Windows.Forms.dll', `/out:${exe}`, path.resolve('docs/implementation/session-ah-titan-evidence/TitanFixture.cs')], { encoding: 'utf8', windowsHide: true })
fs.writeFileSync(path.join(evidence, 'compiler.log'), `${compiled.stdout}\n${compiled.stderr}`)
if (compiled.status !== 0) throw new Error('Fixture compilation failed; no desktop action performed')
const child = spawn(exe, [receipt, label], { stdio: 'ignore' })
const host = new PowerShellDesktopHost()
const startedAt = new Date().toISOString()
let report
try {
  const deadline = Date.now() + 30000
  let target
  while (Date.now() < deadline) {
    const elements = await host.findElements(label)
    target = elements.find(element => element.pid === child.pid && element.name === label && element.role.toLowerCase().includes('button') && element.enabled && !element.offscreen && !element.isPassword)
    if (target) break
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  if (!target) throw new Error('No exact owned visible fixture button; no action performed')
  const invoked = await host.invokeElement(target.id)
  if (!invoked.ok) throw new Error(invoked.note)
  const deadlineAfter = Date.now() + 5000
  while (!fs.existsSync(receipt) && Date.now() < deadlineAfter) await new Promise(resolve => setTimeout(resolve, 100))
  const actual = fs.readFileSync(receipt, 'utf8')
  if (actual !== 'authorized-fixture-button-invoked') throw new Error('Fixture action receipt mismatch')
  report = { passed: true, startedAt, finishedAt: new Date().toISOString(), target: { pid: target.pid, role: target.role, matchedOwnedProcess: target.pid === child.pid }, action: 'PowerShellDesktopHost.invokeElement', actual, scope: 'Real Windows UIA invocation on an owned visible WinForms fixture. No screenshots, clipboard, private files, external network, model planning or full app permission path.' }
} catch (error) {
  report = { passed: false, startedAt, finishedAt: new Date().toISOString(), error: String(error) }
  process.exitCode = 1
} finally {
  await host.dispose()
  if (child.exitCode === null) {
    const closed = new Promise(resolve => child.once('exit', resolve))
    child.kill()
    await closed
  }
  fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify(report, null, 2) + '\n')
  // Remove only this script's unique disposable fixture directory.
  fs.rmSync(root, { recursive: true })
}
console.log(JSON.stringify(report))
