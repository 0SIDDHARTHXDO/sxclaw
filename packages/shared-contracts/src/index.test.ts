import { describe, expect, it } from 'vitest'
import { appInfoResultSchema, IPC_CHANNELS } from './index'

describe('appInfoResultSchema', () => {
  it('accepts a valid app information envelope', () => {
    const result = appInfoResultSchema.safeParse({
      ok: true,
      data: {
        name: 'OpenAssist Desktop',
        version: '0.1.0',
        platform: 'win32',
        isPackaged: false
      }
    })

    expect(result.success).toBe(true)
  })

  it('rejects unknown platforms', () => {
    const result = appInfoResultSchema.safeParse({
      ok: true,
      data: {
        name: 'OpenAssist Desktop',
        version: '0.1.0',
        platform: 'android',
        isPackaged: false
      }
    })

    expect(result.success).toBe(false)
  })
})

describe('IPC_CHANNELS', () => {
  it('registers Stage 2 chat, settings, and profile channels', () => {
    expect(IPC_CHANNELS.chatRenameSession).toBe('chat:rename-session')
    expect(IPC_CHANNELS.chatDeleteSession).toBe('chat:delete-session')
    expect(IPC_CHANNELS.chatArchiveSession).toBe('chat:archive-session')
    expect(IPC_CHANNELS.chatSearch).toBe('chat:search')
    expect(IPC_CHANNELS.chatExport).toBe('chat:export')
    expect(IPC_CHANNELS.chatRegenerate).toBe('chat:regenerate')
    expect(IPC_CHANNELS.chatAppendNotice).toBe('chat:append-notice')
    expect(IPC_CHANNELS.appSettingsGet).toBe('app-settings:get')
    expect(IPC_CHANNELS.appSettingsUpdate).toBe('app-settings:update')
    expect(IPC_CHANNELS.profileGet).toBe('profile:get')
    expect(IPC_CHANNELS.profileUpdate).toBe('profile:update')
    expect(IPC_CHANNELS.telegramGetStatus).toBe('telegram:get-status')
    expect(IPC_CHANNELS.telegramConfigure).toBe('telegram:configure')
    expect(IPC_CHANNELS.telegramStartPairing).toBe('telegram:start-pairing')
    expect(IPC_CHANNELS.telegramDisconnect).toBe('telegram:disconnect')
  })
})
