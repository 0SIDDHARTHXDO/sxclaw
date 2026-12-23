import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { MAX_OPERATOR_GOALS } from '@openassist/shared-contracts'
import type { MissionProgress } from '@openassist/computer-use'

interface Cipher {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(bytes: Buffer): string
}
const point = z.object({
  completed: z.number().int().min(0).max(MAX_OPERATOR_GOALS - 1), total: z.number().int().min(1).max(MAX_OPERATOR_GOALS),
  step: z.number().int().min(0).max(200), lastAction: z.string().regex(/^[a-z0-9_]{1,64}$/),
  pending: z.boolean(), verifiedBy: z.array(z.string().regex(/^[a-z0-9_]{1,64} \([AB]\)$/)).max(MAX_OPERATOR_GOALS)
}).strict().refine(p => p.completed === p.verifiedBy.length && p.completed < p.total)

export const demoSteps = z.array(z.object({
  exe: z.string().regex(/^[\w .-]+\.exe$/i).max(100),
  role: z.string().regex(/^(button|checkbox|menuitem|tabitem|radiobutton|splitbutton|treeitem|listitem)$/),
  name: z.string().trim().min(1).max(80).regex(/^[\p{L}\p{M}\p{N} &._+()…'-]+$/u)
}).strict()).min(1).max(20)
export type DemoSteps = z.infer<typeof demoSteps>
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const week = 7 * 86400000

/** The envelope binds even copied files to the original account and task. */
export class OperatorProgress {
  private readonly scope: string
  private readonly task: string
  constructor(private dir: string, private cipher: Cipher, account: string | null,
    workspace: string | null, task: string, background: boolean, apps: readonly string[]) {
    this.scope = hash([1, account, workspace])
    this.task = hash([this.scope, task.trim(), background, [...apps].sort()])
  }
  private path(id: string) { return join(this.dir, id + '.bin') }
  private async store(id: string, data: unknown) {
    if (!this.cipher.isEncryptionAvailable()) throw Error('Windows secure storage is unavailable.')
    const bytes = this.cipher.encryptString(JSON.stringify({ id, at: Date.now(), data }))
    await mkdir(this.dir, {recursive:true})
    const temp = this.path(randomUUID())
    try {
      await writeFile(temp, bytes, {flag:'wx',mode:0o600})
      await rename(temp, this.path(id))
    } finally { await rm(temp, {force:true}) }
  }
  private async load<T>(id: string, shape: z.ZodType<T>) {
    const path = this.path(id)
    const bytes = await readFile(path).catch(error => {
      if (error.code !== 'ENOENT') throw error
      return null
    })
    if (!bytes) return undefined
    try {
      const saved = JSON.parse(this.cipher.decryptString(bytes))
      if (saved.id !== id || !Number.isSafeInteger(saved.at)) throw Error()
      if (id === this.task && Date.now() - saved.at > week) {
        await rm(path, {force:true})
        return undefined
      }
      return shape.parse(saved.data)
    } catch { throw Error('Saved progress is unavailable or damaged. Check existing results before starting again.') }
  }
  loadProgress() { return this.load(this.task, point) }
  saveProgress(value: MissionProgress) {
    return value.completed === value.total ? this.clear() : this.store(this.task, point.parse(value))
  }
  clear() { return rm(this.path(this.task), {force:true}) }
  loadWorkflow() { return this.load(this.scope, demoSteps) }
  saveWorkflow(value: DemoSteps) { return this.store(this.scope, demoSteps.parse(value)) }
  forgetWorkflow() { return rm(this.path(this.scope), {force:true}) }
}
