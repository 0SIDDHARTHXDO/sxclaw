import { createHash } from 'node:crypto'
import { lstat, open } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { CodeTask } from '@openassist/shared-contracts'

// A plan can select compiler tasks, never supply an executable, arguments or a shell.
// Folder names are lookup keys only. The runner resolves all directories again.
const recipes = {
  rust: 'cargo:build',
  cpp: 'cmake:build',
  dotnet: 'dotnet:build',
  python: 'python:check',
  go: 'go:build'
} as const
const schema = z
  .object({
    version: z.literal(1),
    steps: z
      .array(
        z
          .object({
            tool: z.enum(['rust', 'cpp', 'dotnet', 'python', 'go']),
            folder: z
              .string()
              .min(1)
              .max(240)
              .refine(
                (s) =>
                  s === '.' ||
                  (!/[\\:\x00-\x1f]/u.test(s) && s.split('/').every((part) => part && part !== '.' && part !== '..'))
              )
          })
          .strict()
      )
      .min(2)
      .max(12)
  })
  .strict()

export function resolveCompilerPlan(input: unknown, tasks: readonly CodeTask[]): CodeTask {
  const result = schema.safeParse(input)
  if (!result.success)
    throw new Error(
      'Expected version 1 and 2–12 steps with tool (rust, cpp, dotnet, python or go) and workspace-relative folder.'
    )
  const steps = result.data.steps.map(({ tool, folder }) => {
    const prefix = recipes[tool]
    const matches = tasks.filter(
      (t) =>
        (t.cwd ?? '') === (folder === '.' ? '' : folder) &&
        (t.id === prefix || t.id.startsWith(prefix + '@')) &&
        t.source === prefix.split(':')[0] &&
        !t.shell &&
        !t.isBackground
    )
    if (matches.length !== 1)
      throw new Error(
        'Expected one detected ' + tool + ' build in ' + folder + '. Check the folder and project manifest.'
      )
    return matches[0]!
  })
  if (new Set(steps.map((t) => t.id)).size !== steps.length) throw new Error('A build step is listed twice.')
  const final = steps.at(-1)!
  const prerequisites: string[] = []
  for (const step of steps) {
    // The regular dotnet build task uses --no-restore. Include the matching
    // restore in the reviewed sequence so it works on a clean checkout too.
    if (step.source === 'dotnet' && step.argv.includes('--no-restore')) {
      const restore = tasks.filter(
        (t) =>
          t.source === 'dotnet' &&
          (t.cwd ?? '') === (step.cwd ?? '') &&
          (t.id === 'dotnet:restore' || t.id.startsWith('dotnet:restore@')) &&
          !t.shell &&
          !t.isBackground
      )
      if (restore.length !== 1)
        throw new Error('Cannot resolve .NET restore. Open the project folder and refresh Tasks.')
      prerequisites.push(restore[0]!.id)
    }
    if (step !== final) prerequisites.push(step.id)
    else prerequisites.push(...(step.dependsOn ?? []))
  }
  const display = result.data.steps.map((s) => s.tool + ' (' + s.folder + ')').join(' → ')
  if (display.length > 380 || prerequisites.length > 16) throw new Error('Split this plan into smaller builds.')
  // A plan ID covers the exact prerequisite commands too, including CMake configure.
  const graph = new Map<string, CodeTask>()
  const collect = (task: CodeTask): void => {
    if (graph.has(task.id)) return
    graph.set(task.id, task)
    for (const id of task.dependsOn ?? []) {
      const dep = tasks.find((t) => t.id === id)
      if (!dep || dep.shell || dep.isBackground || dep.source !== task.source) {
        throw new Error('Cannot resolve a compiler prerequisite. Refresh the detected project tasks.')
      }
      collect(dep)
    }
  }
  for (const id of prerequisites) {
    const task = tasks.find((t) => t.id === id)
    if (!task) throw new Error('Missing compiler prerequisite. Refresh Tasks.')
    collect(task)
  }
  collect(final)
  const digest = createHash('sha256')
    .update(JSON.stringify([prerequisites, [...graph.values()]]))
    .digest('hex')
    .slice(0, 24)
  return {
    ...final,
    id: 'compiler:plan:' + digest,
    source: 'compiler',
    label: 'Build workspace · ' + steps.length + ' stages',
    commandPreview: display,
    dependsOn: prerequisites,
    dependsOrder: 'sequence',
    // Always request review. Build scripts can fetch packages even with a local toolchain.
    network: true
  }
}

export async function detectCompilerPlan(root: string, tasks: CodeTask[], notes: string[]): Promise<void> {
  const file = join(root, 'sxclaw.build.json')
  const info = await lstat(file).catch((error) => {
    if (error.code !== 'ENOENT') notes.push('Cannot read sxclaw.build.json. Check file permissions.')
    return null
  })
  if (!info) return
  const invalid = 'Use a regular sxclaw.build.json file of at most 16 KiB.'
  if (!info.isFile() || info.size > 16384) {
    notes.push(invalid)
    return
  }
  try {
    const fd = await open(file, 'r')
    let raw: string
    try {
      const check = await fd.stat()
      if (!check.isFile() || check.dev !== info.dev || check.ino !== info.ino || check.size > 16384) throw new Error()
      const bytes = Buffer.alloc(16385)
      const { bytesRead } = await fd.read(bytes, 0, bytes.length, 0)
      if (bytesRead !== check.size) throw new Error()
      raw = bytes.toString('utf8', 0, bytesRead).replace(/^\uFEFF/u, '')
    } finally {
      await fd.close()
    }
    const json: unknown = JSON.parse(raw)
    try {
      const plan = resolveCompilerPlan(json, tasks.slice(0, 511))
      tasks.unshift(plan)
    } catch (error) {
      notes.unshift('sxclaw.build.json — ' + (error as Error).message)
    }
  } catch {
    notes.unshift('Cannot parse sxclaw.build.json. Check JSON syntax and file permissions.')
  }
}
