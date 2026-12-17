import { describe, it, expect } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { nativeProfileEnvironment } from './code-task-service'

describe.skipIf(process.platform !== 'win32')('Windows native profiler runtime', () => {
  it('orders only the conflicting DLL folder after a bundled MinGW compiler and preserves the parent', async () => {
    const root = await mkdtemp(join(tmpdir(), 'SX runtime '))
    try {
      const [llvm, gcc, other] = ['llvm', 'gcc', 'other'].map(dir => join(root, dir)) as [string,string,string]
      for (const dir of [llvm, gcc, other]) await mkdir(dir)
      for (const path of ['llvm/lldb-dap.exe','llvm/libwinpthread-1.dll','gcc/g++.exe','gcc/libwinpthread-1.dll']) {
        await writeFile(join(root, path),'')
      }
      const env = {Path:[llvm,other,gcc].join(';'),PATHEXT:'.EXE'}
      expect(nativeProfileEnvironment(env)).toBe(env)
      await writeFile(join(gcc, 'cmake.exe'),'')
      const result = nativeProfileEnvironment(env)
      expect(result.Path).toBe([other,gcc,llvm].join(';'))
      expect(env.Path).toBe([llvm,other,gcc].join(';'))
      expect(nativeProfileEnvironment(result)).toBe(result)
      expect(nativeProfileEnvironment({PATH:env.Path,PATHEXT:env.PATHEXT}).PATH).toBe(result.Path)
      await writeFile(join(other, 'cmake.exe'),'')
      expect(nativeProfileEnvironment(env)).toBe(env)
    } finally {
      await rm(root, {recursive:true, force:true, maxRetries:5})
    }
  })
})
