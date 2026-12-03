import { describe, expect, it } from 'vitest'
import { BANNED_ERROR_PHRASES } from '@openassist/shared-contracts'
import { en } from '../locales/en'
import { hi } from '../locales/hi'
import { opError } from '../errors/opError'
import { adaptersErrorToSx, codePanelErrorToSx, debugPanelErrorToSx, type AdaptersOp, type CodePanelOp, type DebugPanelOp } from './apertureErrorModel'

const distinct = (titles: readonly string[]): void => {
  expect(new Set(titles).size).toBe(titles.length)
  for (const title of titles) for (const phrase of BANNED_ERROR_PHRASES) expect(title).not.toContain(phrase)
}

describe('debugPanelErrorToSx', () => {
  it('titles launch vs control and localizes to Hindi', () => {
    const ops: readonly DebugPanelOp[] = ['launch', 'control']
    const titles = ops.map((op) => debugPanelErrorToSx(opError(op, 'x'), en).what)
    expect(titles).toEqual([en.debugErrLaunch, en.debugErrControl])
    distinct(titles)
    expect(debugPanelErrorToSx(opError('control', 'x'), hi).what).toBe(hi.debugErrControl)
  })
})

describe('codePanelErrorToSx', () => {
  it('titles servers/open/query distinctly and keeps the cause', () => {
    const ops: readonly CodePanelOp[] = ['servers', 'open', 'query']
    const titles = ops.map((op) => codePanelErrorToSx(opError(op, 'x'), en).what)
    expect(titles).toEqual([en.codePanelErrServers, en.codePanelErrOpen, en.codePanelErrQuery])
    distinct(titles)
    expect(codePanelErrorToSx(opError('open', { code: 'E-IDE', message: 'openssl missing' }), en).why).toBe('openssl missing')
    expect(codePanelErrorToSx(opError('query', 'x'), hi).what).toBe(hi.codePanelErrQuery)
  })
})

describe('adaptersErrorToSx', () => {
  it('titles all four adapter ops and localizes to Hindi', () => {
    const ops: readonly AdaptersOp[] = ['scan', 'resolve', 'probe', 'spike']
    const titles = ops.map((op) => adaptersErrorToSx(opError(op, 'x'), en).what)
    expect(titles).toEqual([en.adaptersErrScan, en.adaptersErrResolve, en.adaptersErrProbe, en.adaptersErrSpike])
    distinct(titles)
    expect(adaptersErrorToSx(opError('spike', 'x'), hi).what).toBe(hi.adaptersErrSpike)
  })
})
