import { describe, expect, it } from 'vitest'
import type { ProjectSetupEntry } from '../../../../packages/shared-contracts/src/project-setup'
import { setupSelection } from './WorkspaceTrustFlow'

function tool(id: string, dependencies: string[] = [], state: ProjectSetupEntry['state'] = 'planned'): ProjectSetupEntry {
  return {
    id, dependencies, state, tool: id, language: null, label: id, version: null, action: 'download',
    source: null, checksum: null, sizeBytes: null, destination: null, licenses: [], bytes: 0, message: null
  }
}

describe('Project setup review', () => {
  const android = [tool('jdk'), tool('gradle', ['jdk']), tool('wrapper', ['gradle']), tool('cmdline', ['jdk']), tool('flutter')]
  it('orders shared Android prerequisites once without selecting other tools', () => {
    expect(setupSelection(android, ['wrapper', 'cmdline'])).toEqual(['jdk', 'gradle', 'wrapper', 'cmdline'])
  })
  it('deselects dependent tools when the user removes the JDK', () => {
    expect(setupSelection(android, ['wrapper', 'cmdline', 'flutter'], 'jdk')).toEqual(['flutter'])
  })
  it('keeps a shared requirement and unrelated selections when only one dependent is removed', () => {
    expect(setupSelection(android, ['wrapper', 'cmdline', 'flutter'], 'gradle')).toEqual(['jdk', 'cmdline', 'flutter'])
  })
  it('skips already verified tools and unsupported manual downloads', () => {
    const entries = [tool('jdk', [], 'ready'), tool('gradle', ['jdk']), { ...tool('extra'), action: 'manual' as const }]
    expect(setupSelection(entries, ['gradle', 'extra'])).toEqual(['gradle'])
  })
})
