import { describe, expect, it } from 'vitest'
import {
  approvedBatchGrantScope,
  approvedBatchItemIds,
  batchConfirmationRequestSchema,
  confirmationRequestSchema,
  confirmationResponseSchema,
  confirmationResponseTypeSchema,
  isConfirmationApproved,
  type ConfirmationRequest
} from './approval'

const request: ConfirmationRequest = {
  id: 'confirmation-1',
  category: 'write',
  risk: 'high',
  title: 'Update project settings',
  description: 'Change the selected project configuration files.',
  scopes: ['project-settings'],
  paths: ['C:\\workspace\\project\\settings.json'],
  preview: '{ "enabled": true }',
  createdAt: '2026-09-09T10:00:00.000Z',
  expiresAt: '2026-09-09T10:05:00.000Z'
}

describe('confirmation request contract', () => {
  it('accepts a complete request with exact scopes, paths, and a preview', () => {
    expect(confirmationRequestSchema.parse(request)).toEqual(request)
  })

  it('accepts requests without an optional preview', () => {
    const { preview: _preview, ...withoutPreview } = request

    expect(confirmationRequestSchema.safeParse(withoutPreview).success).toBe(true)
  })

  it('permits a scope-only or path-only request', () => {
    expect(
      confirmationRequestSchema.safeParse({ ...request, paths: [] }).success
    ).toBe(true)
    expect(
      confirmationRequestSchema.safeParse({ ...request, scopes: [] }).success
    ).toBe(true)
  })

  it('rejects requests with no exact scope or path', () => {
    expect(
      confirmationRequestSchema.safeParse({ ...request, scopes: [], paths: [] })
        .success
    ).toBe(false)
  })

  it.each([
    ['id', ''],
    ['title', '   '],
    ['description', ''],
    ['category', 'unknown'],
    ['risk', 'critical'],
    ['createdAt', 'not-a-date'],
    ['expiresAt', '2026-09-09']
  ])('rejects an invalid %s', (field, value) => {
    expect(
      confirmationRequestSchema.safeParse({ ...request, [field]: value }).success
    ).toBe(false)
  })

  it('requires expiration to be strictly after creation', () => {
    expect(
      confirmationRequestSchema.safeParse({
        ...request,
        expiresAt: request.createdAt
      }).success
    ).toBe(false)
    expect(
      confirmationRequestSchema.safeParse({
        ...request,
        expiresAt: '2026-09-09T09:59:59.000Z'
      }).success
    ).toBe(false)
  })

  it('rejects empty scope/path entries and unknown fields', () => {
    expect(
      confirmationRequestSchema.safeParse({ ...request, scopes: [''] }).success
    ).toBe(false)
    expect(
      confirmationRequestSchema.safeParse({ ...request, untrusted: true }).success
    ).toBe(false)
  })

  it('accepts the optional taskScoped / permissionMode hints and rejects an unknown mode', () => {
    expect(
      confirmationRequestSchema.safeParse({ ...request, taskScoped: true, permissionMode: 'trust-task' }).success
    ).toBe(true)
    expect(
      confirmationRequestSchema.safeParse({ ...request, permissionMode: 'bogus' }).success
    ).toBe(false)
  })
})

describe('confirmation response contract', () => {
  it('exposes exactly the supported response types', () => {
    expect(confirmationResponseTypeSchema.options).toEqual([
      'approve',
      'modify',
      'deny',
      'timeout'
    ])
  })

  it.each([
    { requestId: 'confirmation-1', response: 'approve' },
    {
      requestId: 'confirmation-1',
      response: 'modify',
      scopes: ['project-settings'],
      paths: []
    },
    { requestId: 'confirmation-1', response: 'deny' },
    { requestId: 'confirmation-1', response: 'timeout' }
  ] as const)('accepts $response responses', (response) => {
    expect(confirmationResponseSchema.safeParse(response).success).toBe(true)
  })

  it('requires an exact modified scope or path', () => {
    expect(
      confirmationResponseSchema.safeParse({
        requestId: 'confirmation-1',
        response: 'modify',
        scopes: [],
        paths: []
      }).success
    ).toBe(false)
  })

  it('rejects unknown response values, fields, and malformed variants', () => {
    expect(
      confirmationResponseSchema.safeParse({
        requestId: 'confirmation-1',
        response: 'allow'
      }).success
    ).toBe(false)
    expect(
      confirmationResponseSchema.safeParse({
        requestId: 'confirmation-1',
        response: 'deny',
        approved: true
      }).success
    ).toBe(false)
    expect(
      confirmationResponseSchema.safeParse({
        requestId: 'confirmation-1',
        response: 'modify'
      }).success
    ).toBe(false)
  })

  it('grants approval only for a valid explicit approve response', () => {
    expect(
      isConfirmationApproved({
        requestId: 'confirmation-1',
        response: 'approve'
      })
    ).toBe(true)
  })

  it.each([
    { requestId: 'confirmation-1', response: 'modify', scopes: ['safe'], paths: [] },
    { requestId: 'confirmation-1', response: 'deny' },
    { requestId: 'confirmation-1', response: 'timeout' },
    { requestId: 'confirmation-1', response: 'deny', approved: true },
    { requestId: '', response: 'approve' },
    undefined
  ])('fails closed and never approves %#', (response) => {
    expect(isConfirmationApproved(response)).toBe(false)
  })
})

// §30.2 batching: one grouped request, per-item checkboxes. The contract refuses
// malformed groups and fails closed on anything that is not an approve.
describe('batch approval contract', () => {
  const batch = {
    kind: 'batch' as const,
    id: 'batch-1',
    category: 'delete' as const,
    risk: 'high' as const,
    toolKey: 'move_to_trash',
    title: '6 delete actions',
    description: 'Consecutive deletes were grouped.',
    items: [
      { id: 'call-1', title: 'Delete a.ts', description: 'Delete a.ts', scopes: ['move_to_trash'], paths: ['C:/w/a.ts'] },
      { id: 'call-2', title: 'Delete b.ts', description: 'Delete b.ts', scopes: ['move_to_trash'], paths: ['C:/w/b.ts'] }
    ],
    createdAt: '2026-10-27T10:00:00.000Z',
    expiresAt: '2026-10-27T10:05:00.000Z'
  }

  it('accepts a well-formed batch and refuses duplicate item ids', () => {
    expect(batchConfirmationRequestSchema.safeParse(batch).success).toBe(true)
    const duplicated = {
      ...batch,
      items: [batch.items[0], { ...batch.items[1], id: batch.items[0]!.id }]
    }
    expect(batchConfirmationRequestSchema.safeParse(duplicated).success).toBe(false)
  })

  it('refuses an empty item list and unknown keys', () => {
    expect(batchConfirmationRequestSchema.safeParse({ ...batch, items: [] }).success).toBe(false)
    expect(batchConfirmationRequestSchema.safeParse({ ...batch, extra: true }).success).toBe(false)
  })

  it('reads the approved item set and grant scope, failing closed otherwise', () => {
    const approve = {
      kind: 'batch',
      requestId: 'batch-1',
      response: 'approve',
      approvedItemIds: ['call-2'],
      grantScope: 'workspace'
    }
    expect([...approvedBatchItemIds(approve)]).toEqual(['call-2'])
    expect(approvedBatchGrantScope(approve)).toBe('workspace')

    expect(approvedBatchItemIds({ kind: 'batch', requestId: 'batch-1', response: 'deny' }).size).toBe(0)
    expect(approvedBatchItemIds(null).size).toBe(0)
    expect(approvedBatchGrantScope({ kind: 'batch', requestId: 'batch-1', response: 'timeout' })).toBeNull()
    // A malformed approve (no approvedItemIds) approves nothing.
    expect(approvedBatchItemIds({ kind: 'batch', requestId: 'batch-1', response: 'approve' }).size).toBe(0)
  })
})
