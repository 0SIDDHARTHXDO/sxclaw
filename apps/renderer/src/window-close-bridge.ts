/**
 * A deliberately tiny bridge between the always-mounted shell and lazily loaded
 * editor/designer modules.
 *
 * The shell answers native-window close requests without importing Monaco or the
 * designer. Modules publish their real dirty counts and save-all implementations;
 * Save All merges every module's truthful result.
 */

export interface CodeSaveAllResult {
  readonly saved: string[]
  readonly failed: Array<{ path: string; message: string }>
}

interface ModuleBridge {
  dirtyCount: number
  saveAll: (() => Promise<CodeSaveAllResult>) | null
}

const code: ModuleBridge = { dirtyCount: 0, saveAll: null }
const designer: ModuleBridge = { dirtyCount: 0, saveAll: null }

export const setCodeDirtyCount = (count: number): void => {
  code.dirtyCount = Math.max(0, Math.trunc(count))
}

export const getCodeDirtyCount = (): number => code.dirtyCount

export const setDesignerDirtyCount = (count: number): void => {
  designer.dirtyCount = Math.max(0, Math.trunc(count))
}

export const getDesignerDirtyCount = (): number => designer.dirtyCount

export const getWindowDirtyCount = (): number => code.dirtyCount + designer.dirtyCount

export const registerCodeSaveAll = (saveAll: (() => Promise<CodeSaveAllResult>) | null): void => {
  code.saveAll = saveAll
}

export const registerDesignerSaveAll = (saveAll: (() => Promise<CodeSaveAllResult>) | null): void => {
  designer.saveAll = saveAll
}

const runAll = async (bridge: ModuleBridge, missing: string): Promise<CodeSaveAllResult> => {
  if (bridge.saveAll === null) {
    return bridge.dirtyCount === 0 ? { saved: [], failed: [] } : { saved: [], failed: [{ path: '', message: missing }] }
  }
  try {
    return await bridge.saveAll()
  } catch (error) {
    return { saved: [], failed: [{ path: '', message: error instanceof Error ? error.message : 'The files could not be saved.' }] }
  }
}

export const saveAllCode = async (): Promise<CodeSaveAllResult> =>
  await runAll(code, 'The editor is not loaded in this window, so no file was saved.')

/** Save every dirty module before a native close; failures keep the window open. */
export const saveAllWindow = async (): Promise<CodeSaveAllResult> => {
  const first = await runAll(code, 'The editor is not loaded in this window, so no file was saved.')
  const second = await runAll(designer, 'The designer is not loaded in this window, so its changes were not saved.')
  return {
    saved: [...first.saved, ...second.saved],
    failed: [...first.failed, ...second.failed]
  }
}
