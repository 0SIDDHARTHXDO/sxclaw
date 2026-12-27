import { expect, it } from 'vitest'
import { createProviderSchema, previewProviderSchema, updateProviderSchema } from './providers'

it.each([
  ['https://models.example/v1', true], ['http://127.0.0.1:8080/v1', true],
  ['http://[::1]:4123/v1', true], ['http://localhost:11434', true],
  ['http://api.example/v1', false], ['https://name:pass@api.example/v1', false],
  ['https://api.example/v1?token=fixture', false], ['https://api.example/v1#key', false],
  ['file:///tmp/model', false]
] as const)('applies the same endpoint policy to preview, creation and edits for %s', (baseUrl, allowed) => {
  const entry = { kind: 'custom', label: 'Test', apiKey: 'fixture', baseUrl }
  expect(createProviderSchema.safeParse(entry).success).toBe(allowed)
  expect(previewProviderSchema.safeParse(entry).success).toBe(allowed)
  expect(updateProviderSchema.safeParse({ id: '11111111-1111-4111-8111-111111111111', baseUrl }).success).toBe(allowed)
})
