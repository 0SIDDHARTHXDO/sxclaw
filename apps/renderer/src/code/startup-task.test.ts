import { expect, it } from 'vitest'
import type { CodeTask } from '@openassist/shared-contracts'
import { selectStartupTask } from './startup-task'

function app(name: string, solution: string): CodeTask {
  return {
    id: 'msbuild:run:' + name, argv: ['MSBuild.exe', './' + name + '.vcxproj'],
    commandPreview: name, cwd: 'src/deep/apps', source: 'compiler', label: name, solutionPaths: [solution]
  }
}

it('selects only the application of the active solution and requires a choice for multiple outputs', () => {
  const a = app('A', 'A.sln')
  const b = app('B', 'B.slnx')
  expect(selectStartupTask([a, b], 'B.slnx')).toBe(b)
  expect(selectStartupTask([a, b], 'Other.sln')).toBeUndefined()
  expect(selectStartupTask([a, b], 'src/deep/apps/A.vcxproj')).toBe(a)
  expect(() => selectStartupTask([a, app('C', 'A.sln')], 'A.sln')).toThrow(/application/)
})

it('keeps a selected library from launching a neighboring executable', () => {
  const run = app('Shop', 'Shop.sln')
  const lib = { ...run, id: 'msbuild:lib:Debug', argv: ['MSBuild.exe', './Core.vcxproj', '/t:Build'] }
  expect(() => selectStartupTask([run, lib], 'src/deep/apps/Core.vcxproj')).toThrow(/no startup/)
  expect(selectStartupTask([run], 'src/deep/apps/Managed.csproj')).toBeUndefined()
  expect(selectStartupTask([run], 'src/deep/apps/main.cpp')).toBe(run)
})
