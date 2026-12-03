import { describe, expect, it } from 'vitest'
import {
  BuildProfileError,
  envReferenceStatus,
  BuildProfileService,
  EMPTY_BUILD_PROFILE,
  overridesForNode,
  parseBuildProfile,
  redactSecretValues
} from './build-profile'

const memoryStore = () => {
  const values = new Map<string, unknown>()
  return { store: { get: (key: string) => values.get(key), set: (key: string, value: unknown) => { values.set(key, value) } }, values }
}

describe('build profiles', () => {
  it('validates configuration, args, targets and env references', () => {
    const profile = parseBuildProfile({
      configuration: 'release',
      target: 'x86_64-unknown-linux-gnu',
      args: { 'packages/app': ['--verbose', '--jobs=2'] },
      envRefs: { BUILD_TOKEN: 'build-token' }
    })
    expect(profile).toMatchObject({ configuration: 'release', target: 'x86_64-unknown-linux-gnu' })

    const invalid = (input: unknown): string => {
      try {
        parseBuildProfile(input)
        return 'accepted'
      } catch (error) {
        return (error as BuildProfileError).code
      }
    }
    expect(invalid({ configuration: 'debug', target: null, args: { a: ['bad\narg'] }, envRefs: {} })).toBe('E-BUILD-PROFILE-ARGS')
    expect(invalid({ configuration: 'debug', target: 'bad target', args: {}, envRefs: {} })).toBe('E-BUILD-PROFILE-TARGET')
    expect(invalid({ configuration: 'debug', target: null, args: {}, envRefs: { 'BAD-NAME': 'ref' } })).toBe('E-BUILD-PROFILE-ENV')
    expect(invalid({ configuration: 'debug', target: null, args: {}, envRefs: { OK: 'has space' } })).toBe('E-BUILD-PROFILE-ENV')
    expect(invalid({ configuration: 'prod', target: null, args: {}, envRefs: {} })).toBe('E-BUILD-PROFILE-INVALID')
  })

  it('applies per-project args and only provider-supported targets', () => {
    const profile = parseBuildProfile({
      configuration: 'debug', target: 'x86_64-pc-windows-msvc',
      args: { 'svc': ['--locked'] }, envRefs: { TOKEN: 'build-token' }
    })
    expect(overridesForNode(profile, { id: 'svc', kind: 'rust' })).toEqual({
      extraArgs: ['--locked', '--target', 'x86_64-pc-windows-msvc'],
      envRefs: { TOKEN: 'build-token' }
    })
    expect(() => overridesForNode(profile, { id: 'web', kind: 'node' })).toThrow(/does not support a build target/u)
  })

  it('persists per workspace and never mixes them', () => {
    const { store } = memoryStore()
    const service = new BuildProfileService(store)
    expect(service.get('C:/a')).toEqual(EMPTY_BUILD_PROFILE)
    service.save('C:/a', { configuration: 'release', target: null, args: { '.': ['--x'] }, envRefs: {} })
    expect(service.get('C:/a')).toMatchObject({ configuration: 'release', args: { '.': ['--x'] } })
    expect(service.get('C:/b')).toEqual(EMPTY_BUILD_PROFILE)
  })

  it('reports env reference existence without ever returning values', async () => {
    const statuses = await envReferenceStatus(['build-token', 'missing-ref', 'bad ref'], async (reference) =>
      reference === 'build-token' ? 'super-secret-value' : null)
    expect(statuses).toEqual({ 'build-token': 'available', 'missing-ref': 'missing', 'bad ref': 'invalid' })
    expect(JSON.stringify(statuses)).not.toContain('super-secret-value')
  })

  it('redacts every resolved secret value from captured output', () => {
    const output = 'token=abc123 and abc123 again; path=/tmp'
    expect(redactSecretValues(output, ['abc123', ''])).toBe('token=[redacted] and [redacted] again; path=/tmp')
  })
})
