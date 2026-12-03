import { describe, expect, it } from 'vitest'
import { authStatusResultSchema, authStatusSchema, authUserSchema } from './auth'

describe('auth contracts', () => {
  it('accepts a signed-out status', () => {
    expect(authStatusSchema.parse({ state: 'signed-out' })).toEqual({ state: 'signed-out' })
  })

  it('accepts a signed-in status with a user profile', () => {
    const user = { id: 'abc123', email: 'a@b.com', name: 'A B', avatarUrl: null }
    expect(authUserSchema.parse(user)).toEqual(user)
    expect(authStatusSchema.parse({ state: 'signed-in', user })).toEqual({ state: 'signed-in', user })
  })

  it('rejects an unknown state', () => {
    expect(authStatusSchema.safeParse({ state: 'nope' }).success).toBe(false)
  })

  it('wraps status in a result envelope', () => {
    const result = authStatusResultSchema.parse({ ok: true, data: { state: 'signed-out' } })
    expect(result.ok).toBe(true)
  })
})
