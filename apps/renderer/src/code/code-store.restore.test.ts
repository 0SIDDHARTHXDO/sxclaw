/**
 * Renderer store restoration tests with a controlled IPC surface.
 * They prove hydration ordering, stale-workspace rejection, actionable missing
 * files and bounded view-state persistence without a browser process.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const workspaceA = { path: 'C:/ws-a', name: 'A' }
const workspaceB = { path: 'C:/ws-b', name: 'B' }
const recent = (id: string, workspace: { path: string; name: string }) => ({
  id, rootPath: workspace.path, name: workspace.name, permissionLevel: 'edit' as const,
  openedAt: 1, lastOpenedAt: 1, missing: false
})
const uiState = (overrides: Record<string, unknown> = {}) => ({
  sidebarTab: 'explorer', layoutPreset: null, sidebarWidth: 280, sidebarCollapsed: false,
  openTabs: ['a.ts'], activeTab: 'a.ts', pinnedTabs: [], bottomCollapsed: true, bottomHeight: 260,
  bottomTab: 'terminal', aiDockCollapsed: true, aiDockWidth: 400, viewStates: {}, breakpoints: {},
  ...overrides
})
const file = (content: string) => ({ ok: true as const, data: { content, hash: 'h-' + content.length, sizeBytes: content.length, modifiedAt: 1, secretGuarded: false } })

function installWindow(codefs: Record<string, unknown>): void {
  vi.stubGlobal('window', {
    localStorage: { getItem: () => null, setItem: () => undefined },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    desktopApi: { codefs }
  })
}

beforeEach(() => { vi.resetModules() })

describe('Code store restoration', () => {
  it('shares a pending read and ignores a late result after close and reopen', async () => {
    let finish!: (result: ReturnType<typeof file>) => void
    const readFile = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValue(file('new'))
    installWindow({readFile})
    const { useCodeStore } = await import('./code-store')
    useCodeStore.setState({openTabs:['a.ts'],activeTab:'a.ts'})
    const store = useCodeStore.getState()
    const restore = store.retryFile('a.ts')
    const duplicate = store.openFile('a.ts')
    expect(readFile).toHaveBeenCalledTimes(1)
    store.closeTab('a.ts')
    await store.openFile('a.ts')
    finish(file('old'))
    await Promise.all([restore,duplicate])
    expect(useCodeStore.getState().fileCache['a.ts']?.content).toBe('new')
    expect(readFile).toHaveBeenCalledTimes(2)
  })

  it('slow reads do not steal focus from the last requested file', async () => {
    let finish!: (value: ReturnType<typeof file>) => void
    installWindow({ readFile: ({path}:{path:string})=>path==='slow.ts'?new Promise(resolve=>{finish=resolve}):Promise.resolve(file('fast')) })
    const {useCodeStore}=await import('./code-store')
    const slow=useCodeStore.getState().openFile('slow.ts')
    await useCodeStore.getState().openFile('fast.ts')
    finish(file('slow'));await slow
    expect(useCodeStore.getState().activeTab).toBe('fast.ts')
    expect(useCodeStore.getState().openTabs).toEqual(['fast.ts','slow.ts'])
  })

  it('a failed navigation leaves no stale cursor reveal request', async () => {
    installWindow({readFile:async()=>({ok:false,error:{code:'E-CODE-NOT-FOUND',message:'Missing'}})})
    const {useCodeStore}=await import('./code-store')
    await useCodeStore.getState().requestReveal('missing.ts',4,2)
    expect(useCodeStore.getState().pendingReveal).toBeNull()
  })

  it('reloading a background file preserves the selected tab and split focus', async () => {
    let content = 'original'
    installWindow({ readFile: async () => file(content) })
    const { useCodeStore } = await import('./code-store')
    await useCodeStore.getState().openFile('background.ts')
    await useCodeStore.getState().openFile('foreground.ts')
    useCodeStore.getState().addToSplit('foreground.ts')
    content = 'updated from patch'
    await useCodeStore.getState().reloadFile('background.ts')
    expect(useCodeStore.getState().fileCache['background.ts']?.content).toBe(content)
    expect(useCodeStore.getState().activeTab).toBe('foreground.ts')
    expect(useCodeStore.getState().focusedGroup).toBe('secondary')
  })

  it('an earlier pending file read does not steal explicit split focus', async () => {
    let finish!: (value: ReturnType<typeof file>) => void
    installWindow({ readFile: ({ path }: { path: string }) => path === 'slow.ts'
      ? new Promise(resolve => { finish = resolve }) : Promise.resolve(file('ready')) })
    const { useCodeStore } = await import('./code-store')
    await useCodeStore.getState().openFile('ready.ts')
    useCodeStore.getState().addToSplit('ready.ts')
    const slow = useCodeStore.getState().openFile('slow.ts')
    useCodeStore.getState().setFocusedGroup('secondary')
    finish(file('slow'))
    await slow
    expect(useCodeStore.getState().focusedGroup).toBe('secondary')
    expect(useCodeStore.getState().activeTab).toBe('ready.ts')
    expect(useCodeStore.getState().openTabs).toContain('slow.ts')
  })

  it('opens the generated starting file on first window hydration', async () => {
    installWindow({
      getState: async () => ({ ok: true, data: { workspace: workspaceA, recents: [recent('00000000-0000-4000-8000-00000000000a', workspaceA)] } }),
      getUiState: async () => ({ ok: true, data: { state: null } }),
      setUiState: async () => ({ ok: true }),
      detectProjects: async () => ({ ok: true, data: { languages: [], projects: [] } }),
      readFile: async ({ path }: { path: string }) => file(path === '.sxclaw/project.json'
        ? JSON.stringify({ schemaVersion: 1, template: { id: 'python', version: 1 }, project: { name: 'Example' }, providers: { build: null, run: null, debug: null } })
        : 'print("Hello")')
    })
    const { useCodeStore } = await import('./code-store')
    await useCodeStore.getState().hydrate()
    expect(useCodeStore.getState().activeTab).toBe('main.py')
    expect(useCodeStore.getState().fileCache['main.py']?.content).toContain('Hello')
  })
  it('uses project defaults for an unsaved workspace instead of leaking the previous layout', async () => {
    installWindow({
      getState: async () => ({ ok: true, data: { workspace: workspaceA, recents: [recent('00000000-0000-4000-8000-00000000000a', workspaceA)] } }),
      getUiState: async () => ({ ok: true, data: { state: null } }),
      setUiState: async () => ({ ok: true }),
      detectProjects: async () => ({ ok: true, data: { languages: ['java'], projects: [{ kind: 'android', root: '', name: 'app', manifests: [], buildSystems: ['gradle'], capabilities: { build: true, run: true, test: true, debug: true } }] } })
    })
    const { useCodeStore } = await import('./code-store')
    useCodeStore.setState({ sidebarTab: 'git', sidebarCollapsed: true, bottomTab: 'terminal' })
    await useCodeStore.getState().hydrate()
    expect(useCodeStore.getState()).toMatchObject({ sidebarTab: 'android', sidebarCollapsed: false, bottomTab: 'build' })
  })
  it('hydrates the active file first and surfaces a missing file instead of a silent blank', async () => {
    const calls: string[] = []
    const setUiState = vi.fn(async () => ({ ok: true as const }))
    installWindow({
      getState: async () => ({ ok: true, data: { workspace: workspaceA, recents: [recent('00000000-0000-4000-8000-00000000000a', workspaceA)] } }),
      getUiState: async () => ({ ok: true, data: { state: uiState({ openTabs: ['a.ts', 'missing.ts'], activeTab: 'missing.ts', viewStates: { 'a.ts': { cursorLine: 2, cursorColumn: 3, scrollTop: 10, selection: null } } }) } }),
      readFile: async ({ path }: { path: string }) => {
        calls.push(path)
        return path === 'a.ts' ? file('export const a = 1\n') : { ok: false, error: { code: 'E-CODE-NOT-FOUND', message: 'The file no longer exists.' } }
      },
      setUiState,
      detectProjects: async () => ({ ok: true, data: { projects: [] } })
    })
    const { useCodeStore } = await import('./code-store')
    await useCodeStore.getState().hydrate()
    const state = useCodeStore.getState()
    expect(calls[0]).toBe('missing.ts')
    expect(state.activeTab).toBe('missing.ts')
    expect(state.fileCache['a.ts']?.content).toContain('export const a')
    expect(state.fileErrors['missing.ts']).toContain('no longer exists')
    expect(state.viewStates['a.ts']).toEqual({ cursorLine: 2, cursorColumn: 3, scrollTop: 10, selection: null })

    // A retry through the real source service clears the actionable error.
    installWindow({
      getState: async () => ({ ok: true, data: { workspace: workspaceA, recents: [] } }),
      getUiState: async () => ({ ok: true, data: { state: null } }),
      readFile: async () => file('restored\n'),
      setUiState,
      detectProjects: async () => ({ ok: true, data: { projects: [] } })
    })
    expect(await useCodeStore.getState().retryFile('missing.ts')).toBeNull()
  })

  it('discards a file read that resolves after the workspace changed', async () => {
    let resolveRead: ((value: unknown) => void) | undefined
    installWindow({
      getState: async () => ({ ok: true, data: { workspace: workspaceA, recents: [recent('00000000-0000-4000-8000-00000000000a', workspaceA)] } }),
      getUiState: async ({ workspaceId }: { workspaceId: string }) => workspaceId === '00000000-0000-4000-8000-00000000000a'
        ? { ok: true, data: { state: uiState() } }
        : { ok: true, data: { state: null } },
      readFile: async ({ path }: { path: string }) => path === '.sxclaw/project.json'
        ? { ok: false, error: { code: 'E-CODE-NOT-FOUND', message: 'No metadata.' } }
        : await new Promise<unknown>((resolve) => { resolveRead = resolve }) as never,
      openFolder: async () => ({ ok: true, data: { workspace: workspaceB, recents: [recent('00000000-0000-4000-8000-00000000000b', workspaceB)] } }),
      setUiState: async () => ({ ok: true as const }),
      detectProjects: async () => ({ ok: true, data: { projects: [] } })
    })
    const { useCodeStore } = await import('./code-store')
    const hydrating = useCodeStore.getState().hydrate()
    await vi.waitFor(() => { expect(resolveRead).toBeTypeOf('function') })
    expect(await useCodeStore.getState().openFolder('C:/ws-b')).toBeNull()
    resolveRead?.(file('stale workspace content'))
    await hydrating
    const state = useCodeStore.getState()
    expect(state.workspace?.path).toBe('C:/ws-b')
    expect(state.openTabs).toEqual([])
    expect(state.fileCache['a.ts']).toBeUndefined()
    expect(state.viewStates).toEqual({})
  })

  it('persists cursor, selection and scroll only for open tabs', async () => {
    const writes: Array<{ state: { viewStates: Record<string, unknown> } }> = []
    installWindow({
      getState: async () => ({ ok: true, data: { workspace: workspaceA, recents: [recent('00000000-0000-4000-8000-00000000000a', workspaceA)] } }),
      getUiState: async () => ({ ok: true, data: { state: uiState() } }),
      readFile: async () => file('export const a = 1\n'),
      setUiState: async (input: { state: { viewStates: Record<string, unknown> } }) => { writes.push(input); return { ok: true as const } },
      detectProjects: async () => ({ ok: true, data: { projects: [] } })
    })
    const { useCodeStore } = await import('./code-store')
    await useCodeStore.getState().hydrate()
    useCodeStore.getState().setViewState('a.ts', {
      cursorLine: 1, cursorColumn: 5, scrollTop: 0,
      selection: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 5 }
    })
    useCodeStore.getState().setViewState('closed.ts', { cursorLine: 1, cursorColumn: 1, scrollTop: 0, selection: null })
    await vi.waitFor(() => { expect(writes.length).toBeGreaterThan(0) })
    expect(writes.at(-1)?.state.viewStates).toEqual({
      'a.ts': { cursorLine: 1, cursorColumn: 5, scrollTop: 0, selection: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 5 } }
    })
  })
})
