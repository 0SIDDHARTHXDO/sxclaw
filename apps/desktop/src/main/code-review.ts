import type { CodePatchFileDiff } from '@openassist/shared-contracts'
import { parseScript } from './code-project-lens'

type Finding = NonNullable<CodePatchFileDiff['review']>[number]
type Candidate = Finding & { key: string }
const script = /\.[cm]?[jt]sx?$/i
const testPath = /(?:^|\/)(?:tests?|__tests__|spec)\/|(?:\.spec|\.test)\./i
const maxLength = 96_000

// Compare by rule + source fragment rather than line number, so moving a
// pre-existing issue down the file doesn't make it a new finding.
function collect(path: string, value: string) {
  const issues: Candidate[] = []
  if (!value) return issues
  const lines = value.split(/\r?\n/)
  const add = (line: number, message: string, severity: Finding['severity'] = 'warning', stable = false) => {
    issues.push({ line, message, severity, key: message + (stable ? '' : lines[line - 1]?.trim().slice(0, 200)) })
  }
  lines.forEach((line, index) => {
    if (/^(?:<<<<<<< |>>>>>>> )/.test(line)) add(index + 1, 'Resolve the merge marker before applying.', 'error')
  })
  if (/\.json$/i.test(path)) {
    try { JSON.parse(value.replace(/^\uFEFF/, '')) }
    catch (error) {
      const line = Number(/line (\d+)/.exec(String(error))?.[1] ?? 1)
      add(line, 'Check JSON syntax. The new document could not be parsed.', 'error', true)
    }
  }
  if (!script.test(path)) return issues
  try {
    const stack: unknown[] = [parseScript(path, value).program]
    while (stack.length) {
      const item = stack.pop()
      if (Array.isArray(item)) { for (const child of item) stack.push(child); continue }
      if (!item || typeof item !== 'object' || !('type' in item)) continue
      const node = item as {type: string; loc?: {start: {line: number}}; body?: {body?: unknown[]}
        callee?: { type?: string; property?: { name?: string }; object?: { name?: string } }
        arguments?: {async?: boolean}[] }
      const line = node.loc?.start.line ?? 1
      if (node.type === 'DebuggerStatement') add(line, 'Remove the debugger statement before shipping.')
      if (node.type === 'CatchClause' && node.body?.body?.length === 0) add(line, 'Empty catch block. Handle the error or explain why it is safe to ignore.')
      if (node.type === 'CallExpression' && node.callee?.type === 'MemberExpression') {
        const member = node.callee.property?.name
        if (member === 'forEach' && node.arguments?.[0]?.async) add(line, 'forEach does not await async callbacks. Consider for…of or Promise.all.')
        if (testPath.test(path) && /^(?:it|test|describe|suite)$/.test(node.callee.object?.name ?? '') &&
          (member === 'only' || member === 'skip')) add(line, 'Focused or skipped tests can leave changes untested.')
      }
      for (const child of Object.values(node)) if (child && typeof child === 'object') stack.push(child)
    }
  } catch (error) {
    const loc = (error as {loc?: {line?: number}}).loc
    add(loc?.line ?? 1, 'Check syntax. The local JavaScript or TypeScript parser could not read this file.', 'error', true)
  }
  return issues
}

/** Advisory review. No workspace code, plug-ins, configs or build scripts are executed. */
export function reviewDiff(file: CodePatchFileDiff): Finding[] {
  if (file.binary || file.before === file.after) return []
  if (file.change === 'delete') return testPath.test(file.path)
    ? [{ line: 1, severity: 'warning', message: 'Test file removed. Check replacement coverage.' }] : []
  if (Math.max(file.before.length, file.after.length) > maxLength) {
    return [{ line: 1, severity: 'warning', message: 'Local review skipped for this large file. Inspect its diff manually.' }]
  }
  const known = new Map<string, number>()
  for (const issue of collect(file.path, file.before)) known.set(issue.key, (known.get(issue.key) ?? 0) + 1)
  const fresh: Finding[] = []
  if (file.before.trim() && !file.after.trim()) fresh.push({ line: 1, severity: 'warning', message: 'This change empties the file.' })
  for (const { key, ...issue } of collect(file.path, file.after).sort((a, b) => a.line - b.line)) {
    const count = known.get(key) ?? 0
    if (count > 0) known.set(key, count - 1)
    else fresh.push(issue)
  }
  return fresh.sort((a, b) => a.severity === b.severity ? a.line - b.line : a.severity === 'error' ? -1 : 1).slice(0, 12)
}
