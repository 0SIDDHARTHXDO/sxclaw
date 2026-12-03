import { describe, expect, it } from 'vitest'
import { BANNED_ERROR_PHRASES } from '@openassist/shared-contracts'
import { en } from '../locales/en'
import { hi } from '../locales/hi'
import { opError } from '../errors/opError'
import {
  channelsErrorToSx,
  computerUseErrorToSx,
  onboardingErrorToSx,
  permissionsErrorToSx,
  profileErrorToSx,
  providerErrorToSx,
  searchProviderErrorToSx,
  scheduleDialogErrorToSx,
  schedulesPanelErrorToSx,
  skillErrorToSx,
  tutorialErrorToSx,
  type ChannelsOp,
  type ComputerUseOp,
  type OnboardingOp,
  type PermissionsOp,
  type ProfileOp,
  type ProviderOp,
  type SearchProviderOp,
  type ScheduleDialogOp,
  type SchedulesPanelOp,
  type SkillOp,
  type TutorialOp
} from './settingsErrorModel'

describe('profileErrorToSx', () => {
  it('titles load vs save from their locale keys and never uses a banned phrase', () => {
    const ops: readonly ProfileOp[] = ['load', 'save']
    const titles = ops.map((op) => profileErrorToSx(opError(op, { code: 'E-PROFILE', message: 'locked' }), en).what)
    expect(titles).toEqual([en.profileErrLoad, en.profileErrSave])
    expect(new Set(titles).size).toBe(2)
    for (const title of titles) for (const phrase of BANNED_ERROR_PHRASES) expect(title).not.toContain(phrase)
    expect(profileErrorToSx(opError('save', 'x'), hi).what).toBe(hi.profileErrSave)
  })
})

describe('permissionsErrorToSx', () => {
  it('titles load vs revoke and localizes to Hindi', () => {
    const ops: readonly PermissionsOp[] = ['load', 'revoke']
    const titles = ops.map((op) => permissionsErrorToSx(opError(op, 'x'), en).what)
    expect(titles).toEqual([en.permissionsErrLoad, en.permissionsErrRevoke])
    expect(permissionsErrorToSx(opError('revoke', 'x'), hi).what).toBe(hi.permissionsErrRevoke)
  })
})

describe('skillErrorToSx', () => {
  it('titles every skill op distinctly and never uses a banned phrase', () => {
    const ops: readonly SkillOp[] = ['load', 'install', 'toggle', 'select', 'configure', 'run', 'uninstall']
    const titles = ops.map((op) => skillErrorToSx(opError(op, { code: 'E-SKILL', message: 'boom' }), en).what)
    expect(titles).toEqual([
      en.skillErrLoad, en.skillErrInstall, en.skillErrToggle, en.skillErrSelect, en.skillErrConfigure, en.skillErrRun, en.skillErrUninstall
    ])
    expect(new Set(titles).size).toBe(ops.length)
    for (const title of titles) for (const phrase of BANNED_ERROR_PHRASES) expect(title).not.toContain(phrase)
    expect(skillErrorToSx(opError('run', 'x'), hi).what).toBe(hi.skillErrRun)
  })
})

describe('providerErrorToSx / searchProviderErrorToSx', () => {
  it('titles each provider op and each search op from its locale key', () => {
    const providerOps: readonly ProviderOp[] = ['load', 'save', 'remove']
    expect(providerOps.map((op) => providerErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.providerErrLoad, en.providerErrSave, en.providerErrRemove
    ])
    const searchOps: readonly SearchProviderOp[] = ['load', 'save', 'clear', 'browser']
    expect(searchOps.map((op) => searchProviderErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.searchErrLoad, en.searchErrSave, en.searchErrClear, en.searchErrBrowser
    ])
    expect(providerErrorToSx(opError('remove', 'x'), hi).what).toBe(hi.providerErrRemove)
    expect(searchProviderErrorToSx(opError('browser', 'x'), hi).what).toBe(hi.searchErrBrowser)
  })
})

describe('tutorialErrorToSx', () => {
  it('titles load vs complete and localizes to Hindi', () => {
    const ops: readonly TutorialOp[] = ['load', 'complete']
    expect(ops.map((op) => tutorialErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.tutorialErrLoad, en.tutorialErrComplete
    ])
    expect(tutorialErrorToSx(opError('complete', 'x'), hi).what).toBe(hi.tutorialErrComplete)
  })
})

describe('scheduleDialogErrorToSx', () => {
  it('titles save vs validate and keeps the field rule as the cause', () => {
    const ops: readonly ScheduleDialogOp[] = ['save', 'validate']
    expect(ops.map((op) => scheduleDialogErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.schedErrSave, en.schedErrValidate
    ])
    expect(scheduleDialogErrorToSx(opError('validate', en.schedErrFuture), en).why).toBe(en.schedErrFuture)
    expect(scheduleDialogErrorToSx(opError('save', 'x'), hi).what).toBe(hi.schedErrSave)
  })
})

describe('schedulesPanelErrorToSx', () => {
  it('titles all seven scheduler-panel ops distinctly and never uses a banned phrase', () => {
    const ops: readonly SchedulesPanelOp[] = ['load', 'heartbeat', 'toggle', 'run', 'remove', 'history', 'cancel']
    const titles = ops.map((op) => schedulesPanelErrorToSx(opError(op, { code: 'E-SCHEDULE', message: 'boom' }), en).what)
    expect(titles).toEqual([
      en.schedPanelLoad, en.schedPanelHeartbeat, en.schedPanelToggle, en.schedPanelRun, en.schedPanelRemove, en.schedPanelHistory, en.schedPanelCancel
    ])
    expect(new Set(titles).size).toBe(ops.length)
    for (const title of titles) for (const phrase of BANNED_ERROR_PHRASES) expect(title).not.toContain(phrase)
    expect(schedulesPanelErrorToSx(opError('cancel', 'x'), hi).what).toBe(hi.schedPanelCancel)
  })
})

describe('onboardingErrorToSx', () => {
  it('titles validate vs save, keeps the validation cause, and localizes to Hindi', () => {
    const ops: readonly OnboardingOp[] = ['validate', 'save']
    expect(ops.map((op) => onboardingErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.onbErrValidate, en.onbErrSave
    ])
    expect(onboardingErrorToSx(opError('validate', en.onbNeedName), en).why).toBe(en.onbNeedName)
    expect(onboardingErrorToSx(opError('save', 'x'), hi).what).toBe(hi.onbErrSave)
  })
})

describe('channelsErrorToSx / computerUseErrorToSx', () => {
  it('titles every channels op and computer-use op from its locale key', () => {
    const channelsOps: readonly ChannelsOp[] = ['status', 'configure', 'pair', 'disconnect', 'allowlist']
    expect(channelsOps.map((op) => channelsErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.channelsErrStatus, en.channelsErrConfigure, en.channelsErrPair, en.channelsErrDisconnect, en.channelsErrAllowlist
    ])
    const cuOps: readonly ComputerUseOp[] = ['settings', 'start', 'control', 'report']
    expect(cuOps.map((op) => computerUseErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.computerUseErrSettings, en.computerUseErrStart, en.computerUseErrControl, en.computerUseErrReport
    ])
    expect(channelsErrorToSx(opError('pair', 'x'), hi).what).toBe(hi.channelsErrPair)
    expect(computerUseErrorToSx(opError('report', 'x'), hi).what).toBe(hi.computerUseErrReport)
  })
})
