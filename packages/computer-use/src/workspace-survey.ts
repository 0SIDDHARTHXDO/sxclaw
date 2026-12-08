import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, opendir, realpath } from 'node:fs/promises'
import { extname, join, relative, sep } from 'node:path'

const excluded = /^(?:\.git|node_modules|\.aws|\.ssh|\.gnupg|\.env(?:\..*)?|credentials?|secrets?|id_rsa|id_ed25519|wallet|keychain)$/i
const maxEntries = 20000
const hashBudget = 256 * 1024 * 1024

/** Surveys the workspace chosen by the user. This operation never changes a file. */
export async function surveyWorkspace(root: string, duplicates: boolean, signal: AbortSignal, paused = () => false) {
  const check = () => {
    signal.throwIfAborted()
    if (paused()) throw new Error('Survey paused. Resume the task and retry the survey.')
  }
  const base = await realpath(root)
  const directories = [base]
  const files: { path: string; bytes: number; modified: number }[] = []
  const types = new Map<string, number>()
  let entries = 0, skipped = 0, bytes = 0, truncated = false
  while (directories.length && !truncated) {
    check()
    const directory = directories.pop()!
    try {
      if (await realpath(directory) !== directory) { skipped++; continue }
      for await (const item of await opendir(directory)) {
        check()
        if (++entries > maxEntries) { truncated = true; break }
        if (item.isSymbolicLink() || excluded.test(item.name)) { skipped++; continue }
        const path = join(directory, item.name)
        if (item.isDirectory()) { directories.push(path); continue }
        if (!item.isFile()) continue
        try {
          const stat = await lstat(path)
          if (!stat.isFile()) { skipped++; continue }
          files.push({ path, bytes: stat.size, modified: stat.mtimeMs })
          bytes += stat.size
          const ext = extname(item.name).toLowerCase() || '(none)'
          types.set(ext, (types.get(ext) ?? 0) + 1)
        } catch { skipped++ }
      }
    } catch (error) {
      check()
      if (directory === base) throw error
      skipped++
    }
  }
  const groups = new Map<string, string[]>()
  let hashed = 0, unhashed = 0
  if (duplicates) {
    const sizes = new Map<number, number>()
    for (const file of files) sizes.set(file.bytes, (sizes.get(file.bytes) ?? 0) + 1)
    for (const file of files) {
      check()
      if ((sizes.get(file.bytes) ?? 0) < 2) continue
      if (hashed + file.bytes > hashBudget) { unhashed++; continue }
      try {
        const canonical = await realpath(file.path)
        if (canonical !== file.path || !canonical.startsWith(base.endsWith(sep) ? base : base + sep)) { unhashed++; continue }
        const digest = createHash('sha256')
        let consumed = 0
        for await (const chunk of createReadStream(canonical, { signal, end: Math.max(0, file.bytes - 1) })) {
          check()
          consumed += chunk.length
          digest.update(chunk)
        }
        hashed += consumed
        const after = await lstat(file.path)
        if (consumed !== file.bytes || after.mtimeMs !== file.modified || after.size !== file.bytes) { unhashed++; continue }
        const key = digest.digest('hex')
        const members = groups.get(key) ?? []
        members.push(relative(base, file.path))
        groups.set(key, members)
      } catch { check(); unhashed++ }
    }
  }
  const matches = [...groups.values()].filter(group => group.length > 1)
  return {
    files: files.length, bytes, skippedEntries: skipped, entryLimitReached: truncated,
    topExtensions: [...types.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20),
    largest: files.sort((a, b) => b.bytes - a.bytes).slice(0, 15).map(file => ({ path: relative(base, file.path), bytes: file.bytes })),
    ...(duplicates ? { duplicateGroups: matches.length, duplicateExamples: matches.slice(0, 15).map(group => group.slice(0, 8)), unhashedCandidates: unhashed } : {})
  }
}
