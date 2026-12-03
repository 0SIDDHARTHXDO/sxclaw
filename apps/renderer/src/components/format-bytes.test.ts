import { describe, expect, it } from 'vitest'
import { formatBytes } from './format-bytes'

describe('formatBytes', () => {
  it('shows whole bytes below 1 KiB', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1)).toBe('1 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1023)).toBe('1023 B')
  })

  it('floors a fractional byte count in the B tier', () => {
    expect(formatBytes(512.7)).toBe('512 B')
  })

  it('formats KiB with one decimal', () => {
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(245760)).toBe('240.0 KB')
  })

  it('formats MiB with one decimal', () => {
    expect(formatBytes(1048576)).toBe('1.0 MB')
    expect(formatBytes(5242880)).toBe('5.0 MB')
  })

  it('adds GB and TB tiers instead of overflowing MB', () => {
    expect(formatBytes(2147483648)).toBe('2.0 GB') // 2 GiB
    expect(formatBytes(1099511627776)).toBe('1.0 TB') // 1 TiB
  })

  it('promotes a value that rounds up to 1024 into the next unit', () => {
    expect(formatBytes(1048575)).toBe('1.0 MB') // 1023.999… KB, was "1024.0 KB"
    expect(formatBytes(1073741823)).toBe('1.0 GB') // 1023.999… MB
  })

  it('clamps non-finite or negative input to zero', () => {
    expect(formatBytes(-5)).toBe('0 B')
    expect(formatBytes(Number.NaN)).toBe('0 B')
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('0 B')
  })
})
