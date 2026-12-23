import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { permissionDecisionSchema } from '../../../../packages/shared-contracts/src/sentinel/grants'
import { setupDecisionTarget } from './setup-decision-target'

const scope = {
  workspace: 'C:\\Users\\WDAGUtilityAccount\\AppData\\Local\\Temp\\SX IDE tests 7pHCKN\\QA android',
  ownerId: randomUUID(), userId: randomUUID(), planId: randomUUID()
}
const tools = {
  ...scope,
  entryIds: ['jdk-21.0.13-win-x64', 'ktfmt-0.65.1-win-x64', 'gradle-8.9', 'android-command-line-tools-15859902', 'android-wrapper-properties', 'android-wrapper-scripts'],
  licenseIds: ['android-sdk-terms']
}
function summary(input: Parameters<typeof setupDecisionTarget>[0]) {
  const full = JSON.stringify(input)
  expect(full.length).toBeGreaterThan(400)
  const target = setupDecisionTarget(input)
  expect(permissionDecisionSchema.shape.target.parse(target)).toBe(target)
  const result = JSON.parse(target)
  expect(result.sha256).toBe(createHash('sha256').update(full).digest('hex'))
  return result
}

describe('project approval ledger targets', () => {
  it('keeps a short record readable without changing its format', () => {
    const item = { ...scope, entryIds: ['python'], licenseIds: ['python-psf'] }
    expect(setupDecisionTarget(item)).toBe(JSON.stringify(item))
  })
  it('fits the full Android setup with both Gradle repairs', () => {
    expect(summary(tools)).toMatchObject({ planId: scope.planId, tools: 6, licences: 1 })
  })
  it('retains the identity of the last tool, workspace and licence in a long decision', () => {
    const changed = [
      tools, { ...tools, workspace: scope.workspace + '2' },
      { ...tools, licenseIds: ['other-sdk-terms'] },
      { ...tools, entryIds: [...tools.entryIds.slice(0, -1), 'android-wrapper-other'] }
    ]
    expect(new Set(changed.map(x => summary(x).sha256)).size).toBe(changed.length)
  })
  it('supports SDK package approvals with and without a new licence', () => {
    const input = { ...scope, workspace: 'D:\\' + '資料\\'.repeat(100), packages: ['platform-tools','platforms;android-35','build-tools;34.0.0'] }
    expect(summary({ ...input, acceptedLicenseIds: ['a'.repeat(64)] })).toMatchObject({ packages: 3, licences: 1 })
    expect(summary({ ...input, acceptedLicenseIds: undefined })).toMatchObject({ packages: 3, licences: 0 })
  })
  it('fits long networked build paths while retaining the requested action', () => {
    const item = { identity: JSON.stringify(scope), project: 'sub/'.repeat(120), module: 'app', variant: 'debug', action: 'assemble', allowNetwork: true } as const
    expect(summary(item)).toMatchObject({ variant: 'debug', action: 'assemble', allowNetwork: true })
  })
})
