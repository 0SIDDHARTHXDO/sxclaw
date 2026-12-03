import { describe, expect, it } from 'vitest'
import { toastDuration, visibleToasts, MAX_VISIBLE } from './toastModel'

describe('toastDuration', () => {
  it('gives info and success 5 s', () => {
    expect(toastDuration('info', false)).toBe(5000)
    expect(toastDuration('success', false)).toBe(5000)
  })

  it('extends to 8 s when the toast has an action', () => {
    expect(toastDuration('info', true)).toBe(8000)
    expect(toastDuration('success', true)).toBe(8000)
  })

  it('gives warnings 10 s regardless of an action', () => {
    expect(toastDuration('warning', false)).toBe(10000)
    expect(toastDuration('warning', true)).toBe(10000)
  })

  it('keeps errors on screen until dismissed', () => {
    expect(toastDuration('error', false)).toBeNull()
    expect(toastDuration('error', true)).toBeNull()
  })

  it('honours an explicit override, including a sticky null', () => {
    expect(toastDuration('info', false, 2000)).toBe(2000)
    expect(toastDuration('warning', false, null)).toBeNull()
    expect(toastDuration('error', false, 3000)).toBe(3000)
  })
})

describe('visibleToasts', () => {
  it('shows every toast when at or below the cap', () => {
    expect(visibleToasts([1, 2, 3])).toEqual([1, 2, 3])
    expect(visibleToasts([])).toEqual([])
  })

  it('keeps only the newest MAX_VISIBLE, newest last', () => {
    expect(visibleToasts([1, 2, 3, 4, 5])).toEqual([3, 4, 5])
    expect(MAX_VISIBLE).toBe(3)
  })
})
