import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import type { CodeGitEvent } from '@openassist/shared-contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { CodeGitError, CodeGitService } from './code-git-service'

/**
 * The git service is tested against a REAL repository created in a temp
 * dir with the REAL system git — porcelain parsing and argv safety are the
 * product's security surface, so nothing here is mocked.
 */

const temporaryDirectories: string[] = []
const liveServices: CodeGitService[] = []

const git = (cwd: string, ...args: string[]): string => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true })
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr}`)
  return result.stdout
}

interface Fixture {
  readonly service: CodeGitService
  readonly root: string
  readonly events: CodeGitEvent[]
}

const createFixture = (withRepo = true): Fixture => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-git-test-'))
  temporaryDirectories.push(directory)
  const root = join(directory, 'repo')
  mkdirSync(root, { recursive: true })
  if (withRepo) {
    git(root, 'init', '-b', 'main')
    git(root, 'config', 'user.name', 'Test User')
    git(root, 'config', 'user.email', 'test@example.com')
    git(root, 'config', 'commit.gpgsign', 'false')
    git(root, 'config', 'core.autocrlf', 'false')
    writeFileSync(join(root, 'README.md'), '# fixture\n')
    git(root, 'add', '.')
    git(root, 'commit', '-m', 'initial')
  }
  const events: CodeGitEvent[] = []
  const service = new CodeGitService({
    getWorkspaceRoot: () => root,
    onEvent: (event) => events.push(event)
  })
  liveServices.push(service)
  return { service, root, events }
}

afterEach(() => {
  liveServices.length = 0
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
  }
})

const expectGitError = async (promise: Promise<unknown>, code: string): Promise<void> => {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(CodeGitError)
    expect((error as CodeGitError).code).toBe(code)
    return
  }
  throw new Error(`Expected CodeGitError ${code}, but the call succeeded.`)
}

describe('CodeGitService — status', () => {
  it('reports isRepo: false for a non-repo without pretending', async () => {
    const fixture = createFixture(false)
    const status = await fixture.service.getStatus()
    expect(status.isRepo).toBe(false)
    expect(status.files).toEqual([])
    expect(status.branch).toBeNull()
  })

  it('parses a clean repo state with branch name', async () => {
    const fixture = createFixture()
    const status = await fixture.service.getStatus()
    expect(status.isRepo).toBe(true)
    expect(status.branch).toBe('main')
    expect(status.files).toEqual([])
  })

  it('groups untracked, modified, and staged files correctly', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'new.ts'), 'export const x = 1\n')
    writeFileSync(join(fixture.root, 'README.md'), '# fixture\nchanged\n')

    let status = await fixture.service.getStatus()
    expect(status.files).toHaveLength(2)
    const untracked = status.files.find((file) => file.path === 'new.ts')
    const modified = status.files.find((file) => file.path === 'README.md')
    expect(untracked?.untracked).toBe(true)
    expect(untracked?.staged).toBe(false)
    expect(modified?.unstaged).toBe(true)
    expect(modified?.worktreeStatus).toBe('M')

    await fixture.service.stage(['new.ts'])
    status = await fixture.service.getStatus()
    const staged = status.files.find((file) => file.path === 'new.ts')
    expect(staged?.staged).toBe(true)
    expect(staged?.indexStatus).toBe('A')
  })

  it('reports file deletions with D status', async () => {
    const fixture = createFixture()
    rmSync(join(fixture.root, 'README.md'))
    const status = await fixture.service.getStatus()
    const entry = status.files.find((file) => file.path === 'README.md')
    expect(entry?.worktreeStatus).toBe('D')
    expect(entry?.unstaged).toBe(true)
  })

  it('parses an untracked filename with a space without the non-z quoting (NUL-safe)', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'a b.txt'), 'x\n')
    const status = await fixture.service.getStatus()
    // The old newline parser read git's quoted `"a b.txt"`; -z is NUL-delimited and unquoted.
    expect(status.files.some((file) => file.path === 'a b.txt' && file.untracked)).toBe(true)
    expect(status.files.some((file) => file.path.includes('"'))).toBe(false)
  })

  it('parses a rename with a spaced filename and reports the original path', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'old name.txt'), 'x\n')
    git(fixture.root, 'add', 'old name.txt')
    git(fixture.root, 'commit', '-m', 'add spaced file')
    git(fixture.root, 'mv', 'old name.txt', 'new name.txt')

    const status = await fixture.service.getStatus()
    const renamed = status.files.find((file) => file.path === 'new name.txt')
    expect(renamed?.origPath).toBe('old name.txt')
    expect(renamed?.staged).toBe(true)
  })
})

describe('CodeGitService — staging, commit, diff, log', () => {
  it('stages, commits, and the log records the commit', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'feature.ts'), 'export const feature = true\n')
    await fixture.service.stage(['feature.ts'])
    await fixture.service.commit({ message: 'add feature', stageAll: false })

    const log = await fixture.service.log({ limit: 10 })
    expect(log.entries).toHaveLength(2)
    expect(log.entries[0]?.subject).toBe('add feature')
    expect(log.entries[1]?.subject).toBe('initial')
    expect(fixture.events.some((event) => event.type === 'status')).toBe(true)
  })

  it('diff returns REAL before/after contents, not a patch', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'README.md'), '# fixture\nadded line\n')
    const diff = await fixture.service.diff({ path: 'README.md', staged: false })
    expect(diff.original).toBe('# fixture\n')
    expect(diff.modified).toBe('# fixture\nadded line\n')
    expect(diff.additions).toBe(1)
    expect(diff.deletions).toBe(0)
    expect(diff.untracked).toBe(false)
    expect(diff.deleted).toBe(false)
  })

  it('unstage removes a file from the index', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'to-unstage.ts'), 'export {}\n')
    await fixture.service.stage(['to-unstage.ts'])
    await fixture.service.unstage(['to-unstage.ts'])
    const status = await fixture.service.getStatus()
    const entry = status.files.find((file) => file.path === 'to-unstage.ts')
    expect(entry?.staged).toBe(false)
    expect(entry?.untracked).toBe(true)
  })

  it('discard restores the worktree copy from HEAD', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'README.md'), '# fixture\nwill be lost\n')
    await fixture.service.discard(['README.md'])
    expect(readFileSync(join(fixture.root, 'README.md'), 'utf8')).toBe('# fixture\n')
  })

  it('refuses paths outside the workspace', async () => {
    const fixture = createFixture()
    await expectGitError(fixture.service.stage(['../../outside.ts']), 'E-GIT-OUTSIDE')
    await expectGitError(fixture.service.diff({ path: '../outside.ts', staged: false }), 'E-GIT-OUTSIDE')
  })
})

describe('CodeGitService — branches', () => {
  it('creates, checks out, and lists branches', async () => {
    const fixture = createFixture()
    await fixture.service.createBranch({ name: 'feature-x', checkout: true })
    const status = await fixture.service.getStatus()
    expect(status.branch).toBe('feature-x')

    const branchList = await fixture.service.branches()
    expect(branchList.current).toBe('feature-x')
    expect(branchList.branches.map((entry) => entry.name)).toContain('main')

    await fixture.service.checkout('main')
    const back = await fixture.service.getStatus()
    expect(back.branch).toBe('main')
  })

  it('deletes a merged branch but refuses the current branch and an unmerged one', async () => {
    const fixture = createFixture()
    // `feature` points at the same commit as main, so it is merged and safe to delete.
    git(fixture.root, 'branch', 'feature')
    await fixture.service.deleteBranch('feature')
    expect((await fixture.service.branches()).branches.map((entry) => entry.name)).toEqual(['main'])

    // The checked-out branch is refused.
    await expectGitError(fixture.service.deleteBranch('main'), 'E-GIT-BRANCH')

    // A branch with unmerged commits is refused by `-d` (never `-D`), so no work is lost.
    git(fixture.root, 'checkout', '-b', 'unmerged')
    writeFileSync(join(fixture.root, 'work.txt'), 'x\n')
    git(fixture.root, 'add', 'work.txt')
    git(fixture.root, 'commit', '-m', 'unmerged work')
    git(fixture.root, 'checkout', 'main')
    await expectGitError(fixture.service.deleteBranch('unmerged'), 'E-GIT-BRANCH')
    expect((await fixture.service.branches()).branches.map((entry) => entry.name)).toContain('unmerged')
  })

  it('renames a branch, including the checked-out one', async () => {
    const fixture = createFixture()
    git(fixture.root, 'branch', 'old-name')
    await fixture.service.renameBranch('old-name', 'new-name')
    const names = (await fixture.service.branches()).branches.map((entry) => entry.name)
    expect(names).toContain('new-name')
    expect(names).not.toContain('old-name')

    // Renaming the checked-out branch is allowed and the status branch follows.
    await fixture.service.renameBranch('main', 'trunk')
    expect((await fixture.service.getStatus()).branch).toBe('trunk')
  })

  it('force delete removes an unmerged branch only after the safe delete refuses it', async () => {
    const fixture = createFixture()
    git(fixture.root, 'checkout', '-b', 'unmerged')
    writeFileSync(join(fixture.root, 'work.txt'), 'x\n')
    git(fixture.root, 'add', 'work.txt')
    git(fixture.root, 'commit', '-m', 'unmerged work')
    git(fixture.root, 'checkout', 'main')

    // Safe delete refuses it (git -d), so nothing is lost.
    await expectGitError(fixture.service.deleteBranch('unmerged'), 'E-GIT-BRANCH')
    expect((await fixture.service.branches()).branches.map((entry) => entry.name)).toContain('unmerged')

    // The explicit force path (-D) removes it.
    await fixture.service.deleteBranch('unmerged', true)
    expect((await fixture.service.branches()).branches.map((entry) => entry.name)).not.toContain('unmerged')
  })

  it('stash checkout moves dirty changes to the stash, switches, and can restore them', async () => {
    const fixture = createFixture()
    git(fixture.root, 'branch', 'other')
    writeFileSync(join(fixture.root, 'README.md'), 'changed\n')
    expect((await fixture.service.getStatus()).files.length).toBeGreaterThan(0)

    await fixture.service.checkout('other', true)
    const after = await fixture.service.getStatus()
    expect(after.branch).toBe('other')
    // The change is safe in the stash; the new branch has a clean tree.
    expect((await fixture.service.stashList()).stashes.length).toBeGreaterThan(0)
    expect(after.files).toHaveLength(0)

    // Popping restores the work, so nothing was lost by the switch.
    await fixture.service.stashPop()
    expect((await fixture.service.getStatus()).files.length).toBeGreaterThan(0)
  })

  it('drops a stash without applying it', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'README.md'), 'changed\n')
    await fixture.service.stashSave()
    expect((await fixture.service.stashList()).stashes).toHaveLength(1)

    await fixture.service.stashDrop(0)
    expect((await fixture.service.stashList()).stashes).toHaveLength(0)
  })

  it('amends the previous commit instead of adding another', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'more.txt'), 'x\n')
    await fixture.service.stage(['more.txt'])
    await fixture.service.commit({ message: 'first', stageAll: false })

    await fixture.service.amendCommit({ message: 'amended' })
    const log = await fixture.service.log({ limit: 10 })
    expect(log.entries[0]?.subject).toBe('amended')
    // The original commit is gone — amend rewrote it, it did not add a second commit.
    expect(log.entries.filter((entry) => entry.subject === 'first')).toHaveLength(0)
  })

  it('soft reset moves the branch back but keeps the change staged', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'reset.txt'), 'one\n')
    await fixture.service.stage(['reset.txt'])
    await fixture.service.commit({ message: 'second', stageAll: false })

    await fixture.service.reset({ mode: 'soft', to: 'HEAD~1' })
    const status = await fixture.service.getStatus()
    // The commit is undone, but its content is still staged (never lost).
    expect(status.files.some((file) => file.path === 'reset.txt' && file.staged)).toBe(true)
  })

  it('hard reset discards an uncommitted change', async () => {
    const fixture = createFixture()
    writeFileSync(join(fixture.root, 'README.md'), 'edited\n')
    await fixture.service.reset({ mode: 'hard', to: 'HEAD' })
    expect(readFileSync(join(fixture.root, 'README.md'), 'utf8')).toBe('# fixture\n')
  })

  it('lists, adds, and removes remotes', async () => {
    const fixture = createFixture()
    expect((await fixture.service.remotes()).remotes).toEqual([])

    await fixture.service.addRemote({ name: 'origin', url: 'https://example.com/repo.git' })
    expect((await fixture.service.remotes()).remotes).toMatchObject([
      { name: 'origin', fetchUrl: 'https://example.com/repo.git', pushUrl: 'https://example.com/repo.git' }
    ])

    await fixture.service.renameRemote('origin', 'upstream')
    expect((await fixture.service.remotes()).remotes).toMatchObject([{ name: 'upstream' }])

    await fixture.service.setRemoteUrl('upstream', 'https://example.com/other.git')
    expect((await fixture.service.remotes()).remotes).toMatchObject([{ name: 'upstream', fetchUrl: 'https://example.com/other.git' }])

    await fixture.service.removeRemote('upstream')
    expect((await fixture.service.remotes()).remotes).toEqual([])
  })

  it('push --set-upstream publishes a local branch to the first remote', async () => {
    const fixture = createFixture()
    const remoteDir = mkdtempSync(join(tmpdir(), 'sxclaw-git-remote-'))
    temporaryDirectories.push(remoteDir)
    git(remoteDir, 'init', '--bare')
    await fixture.service.addRemote({ name: 'origin', url: remoteDir })
    expect((await fixture.service.getStatus()).upstream).toBeNull()

    await fixture.service.push(true)
    // The branch now tracks the remote, so a later plain push works.
    expect((await fixture.service.getStatus()).upstream).not.toBeNull()
  })

  it('sets and clears a branch upstream', async () => {
    const fixture = createFixture()
    const remoteDir = mkdtempSync(join(tmpdir(), 'sxclaw-git-remote-'))
    temporaryDirectories.push(remoteDir)
    git(remoteDir, 'init', '--bare')
    await fixture.service.addRemote({ name: 'origin', url: remoteDir })
    await fixture.service.push(true)

    expect(await fixture.service.branches().then((b) => b.branches.find((entry) => entry.name === 'main')?.upstream)).toBe('origin/main')

    await fixture.service.setBranchUpstream('main', null)
    expect((await fixture.service.branches()).branches.find((entry) => entry.name === 'main')?.upstream).toBeNull()

    await fixture.service.setBranchUpstream('main', 'origin/main')
    expect((await fixture.service.branches()).branches.find((entry) => entry.name === 'main')?.upstream).toBe('origin/main')
  })

  it('pages the commit log with a skip cursor', async () => {
    const fixture = createFixture()
    for (const name of ['c1', 'c2', 'c3']) {
      writeFileSync(join(fixture.root, `${name}.txt`), `${name}\n`)
      await fixture.service.stage([`${name}.txt`])
      await fixture.service.commit({ message: name, stageAll: false })
    }

    const first = await fixture.service.log({ limit: 2 })
    expect(first.entries).toHaveLength(2)
    expect(first.truncated).toBe(true)

    const second = await fixture.service.log({ limit: 2, skip: 2 })
    // The second page is OLDER commits — no overlap with the first page.
    const firstHashes = new Set(first.entries.map((entry) => entry.hash))
    for (const entry of second.entries) expect(firstHashes.has(entry.hash)).toBe(false)
    // Together the pages cover every commit.
    expect([...first.entries, ...second.entries].map((entry) => entry.subject)).toEqual(expect.arrayContaining(['c3', 'c2', 'c1']))
  })

  it('reports an in-progress merge with its conflicted files', async () => {
    const fixture = createFixture()
    // Two branches change README.md differently, then a merge conflicts.
    git(fixture.root, 'checkout', '-b', 'other')
    writeFileSync(join(fixture.root, 'README.md'), 'from other\n')
    git(fixture.root, 'commit', '-am', 'other change')
    git(fixture.root, 'checkout', 'main')
    writeFileSync(join(fixture.root, 'README.md'), 'from main\n')
    git(fixture.root, 'commit', '-am', 'main change')
    spawnSync('git', ['merge', 'other'], { cwd: fixture.root, encoding: 'utf8', windowsHide: true })

    const state = await fixture.service.operation()
    expect(state.kind).toBe('merge')
    expect(state.conflicted).toContain('README.md')

    // Aborting clears the operation.
    await fixture.service.abortOperation('merge')
    expect(await fixture.service.operation()).toEqual({ kind: null, conflicted: [] })
  })

  it('finishes a merge once its conflict is resolved', async () => {
    const fixture = createFixture()
    git(fixture.root, 'checkout', '-b', 'other')
    writeFileSync(join(fixture.root, 'README.md'), 'from other\n')
    git(fixture.root, 'commit', '-am', 'other change')
    git(fixture.root, 'checkout', 'main')
    writeFileSync(join(fixture.root, 'README.md'), 'from main\n')
    git(fixture.root, 'commit', '-am', 'main change')
    spawnSync('git', ['merge', 'other'], { cwd: fixture.root, encoding: 'utf8', windowsHide: true })
    expect((await fixture.service.operation()).kind).toBe('merge')

    // Resolve, stage, then finish the merge (a merge continues by committing).
    writeFileSync(join(fixture.root, 'README.md'), 'resolved\n')
    await fixture.service.stage(['README.md'])
    await fixture.service.continueOperation('merge')
    expect(await fixture.service.operation()).toEqual({ kind: null, conflicted: [] })
    expect((await fixture.service.log({ limit: 1 })).entries[0]?.subject).toContain('Merge')
  })

  it('cherry-picks a commit from another branch onto the current one', async () => {
    const fixture = createFixture()
    git(fixture.root, 'checkout', '-b', 'feature')
    writeFileSync(join(fixture.root, 'feature.txt'), 'feature\n')
    git(fixture.root, 'add', 'feature.txt')
    git(fixture.root, 'commit', '-m', 'add feature file')
    const featureHash = (await fixture.service.log({ limit: 1 })).entries[0]!.hash
    git(fixture.root, 'checkout', 'main')
    expect(existsSync(join(fixture.root, 'feature.txt'))).toBe(false)

    await fixture.service.cherryPick(featureHash)
    // The change now exists on main as a NEW commit.
    expect(existsSync(join(fixture.root, 'feature.txt'))).toBe(true)
    expect((await fixture.service.getStatus()).branch).toBe('main')
    expect((await fixture.service.log({ limit: 1 })).entries[0]?.subject).toBe('add feature file')
  })

  it('init turns a plain folder into a repo', async () => {
    const fixture = createFixture(false)
    const status = await fixture.service.init()
    expect(status.isRepo).toBe(true)
    expect(existsSync(join(fixture.root, '.git'))).toBe(true)
  })
})

