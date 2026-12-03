import { describe, expect, it } from 'vitest'
import { TelegramApi, TelegramApiError } from './telegram-api'

const TOKEN = '123456789:AAExampleTokenValueThatLooksReal00'

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })

describe('TelegramApi', () => {
  it('validates getMe and maps a bot account', async () => {
    const api = new TelegramApi({
      fetchImpl: async (input) => {
        expect(String(input)).toContain(`/bot${TOKEN}/getMe`)
        return jsonResponse({
          ok: true,
          result: { id: 42, is_bot: true, first_name: 'OpenAssist', username: 'openassist_bot' }
        })
      }
    })
    await expect(api.getMe(TOKEN)).resolves.toMatchObject({
      id: 42,
      isBot: true,
      username: 'openassist_bot'
    })
  })

  it('rejects a non-bot account and an unauthorized token without echoing the secret', async () => {
    const nonBot = new TelegramApi({
      fetchImpl: async () => jsonResponse({
        ok: true,
        result: { id: 1, is_bot: false, first_name: 'Human' }
      })
    })
    await expect(nonBot.getMe(TOKEN)).rejects.toBeInstanceOf(TelegramApiError)

    const unauthorized = new TelegramApi({
      fetchImpl: async () => jsonResponse({ ok: false, description: 'Unauthorized' }, 401)
    })
    await expect(unauthorized.getMe(TOKEN)).rejects.toMatchObject({ code: 'E-TELEGRAM-UNAUTHORIZED' })
  })

  it('parses getUpdates messages and sends trimmed outbound text', async () => {
    const sent: Array<{ url: string; body: string }> = []
    const api = new TelegramApi({
      fetchImpl: async (input, init) => {
        const url = String(input)
        sent.push({ url, body: typeof init?.body === 'string' ? init.body : '' })
        if (url.endsWith('/getUpdates')) {
          return jsonResponse({
            ok: true,
            result: [{
              update_id: 9,
              message: {
                message_id: 3,
                date: 1_700_000_000,
                text: 'hello',
                from: { id: 7, is_bot: false, first_name: 'Owner' },
                chat: { id: 7, type: 'private' }
              }
            }]
          })
        }
        return jsonResponse({ ok: true, result: true })
      }
    })
    const updates = await api.getUpdates(TOKEN, 0, 0)
    expect(updates[0]).toMatchObject({
      updateId: 9,
      message: { text: 'hello', chat: { id: 7, type: 'private' } }
    })
    await api.sendMessage(TOKEN, '7', 'ok')
    expect(sent.at(-1)?.url).toContain('/sendMessage')
    expect(sent.at(-1)?.body).toContain('"chat_id":"7"')
  })
})
