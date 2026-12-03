import { describe, expect, it } from 'vitest'
import { inQuietHours } from './quiet-hours'

// Local-time clock at HH:MM (month/day are irrelevant — the predicate reads only
// getHours()/getMinutes()). Constructed with the local-time Date ctor so it lines
// up with the local getters inQuietHours uses.
const at = (h: number, min = 0): Date => new Date(2024, 0, 1, h, min)

describe('inQuietHours', () => {
  it('is never quiet when the schedule is disabled', () => {
    // The enabled flag gates the whole predicate: a disabled schedule can never
    // silence anything, even at a time that would otherwise be inside the window.
    expect(inQuietHours(false, '22:00', '07:00', at(23, 0))).toBe(false)
    expect(inQuietHours(false, '00:00', '23:59', at(12, 0))).toBe(false)
  })

  it('applies a non-wrapping window with [from,to) boundaries', () => {
    // 09:00 -> 17:00: at/after from, strictly before to.
    expect(inQuietHours(true, '09:00', '17:00', at(12, 0))).toBe(true)
    expect(inQuietHours(true, '09:00', '17:00', at(9, 0))).toBe(true) // from is inclusive
    expect(inQuietHours(true, '09:00', '17:00', at(16, 59))).toBe(true)
    expect(inQuietHours(true, '09:00', '17:00', at(17, 0))).toBe(false) // to is exclusive
    expect(inQuietHours(true, '09:00', '17:00', at(8, 59))).toBe(false)
    expect(inQuietHours(true, '09:00', '17:00', at(17, 1))).toBe(false)
  })

  it('wraps past midnight when from is later than to (the 22:00->07:00 default)', () => {
    expect(inQuietHours(true, '22:00', '07:00', at(23, 30))).toBe(true) // late night
    expect(inQuietHours(true, '22:00', '07:00', at(0, 0))).toBe(true) // midnight
    expect(inQuietHours(true, '22:00', '07:00', at(6, 59))).toBe(true) // pre-dawn
    expect(inQuietHours(true, '22:00', '07:00', at(22, 0))).toBe(true) // from inclusive
    expect(inQuietHours(true, '22:00', '07:00', at(7, 0))).toBe(false) // to exclusive
    expect(inQuietHours(true, '22:00', '07:00', at(12, 0))).toBe(false) // midday gap
    expect(inQuietHours(true, '22:00', '07:00', at(21, 59))).toBe(false) // just before from
  })

  it('treats an equal from/to as an empty window (never quiet), not all-day', () => {
    // A mis-set pair must not silently mute every surface for 24h.
    expect(inQuietHours(true, '08:00', '08:00', at(8, 0))).toBe(false)
    expect(inQuietHours(true, '08:00', '08:00', at(20, 0))).toBe(false)
    expect(inQuietHours(true, '00:00', '00:00', at(0, 0))).toBe(false)
  })

  it('handles a window anchored at midnight', () => {
    // 00:00 -> 06:00 is a normal (non-wrapping) window because from < to.
    expect(inQuietHours(true, '00:00', '06:00', at(0, 0))).toBe(true) // from inclusive
    expect(inQuietHours(true, '00:00', '06:00', at(5, 59))).toBe(true)
    expect(inQuietHours(true, '00:00', '06:00', at(6, 0))).toBe(false) // to exclusive
    expect(inQuietHours(true, '00:00', '06:00', at(23, 59))).toBe(false)
  })

  it('fails open (returns false) on unparseable or out-of-range times', () => {
    // Bad config should notify/announce rather than swallow alerts.
    expect(inQuietHours(true, 'xx:yy', '07:00', at(3, 0))).toBe(false)
    expect(inQuietHours(true, '22:00', 'nope', at(3, 0))).toBe(false)
    expect(inQuietHours(true, '24:00', '07:00', at(3, 0))).toBe(false) // hour > 23
    expect(inQuietHours(true, '22:00', '10:60', at(3, 0))).toBe(false) // minute > 59
    expect(inQuietHours(true, '9:00', '17:00', at(12, 0))).toBe(false) // needs two digits
    expect(inQuietHours(true, '', '07:00', at(3, 0))).toBe(false)
    expect(inQuietHours(true, '22:00', '', at(3, 0))).toBe(false)
  })
})
