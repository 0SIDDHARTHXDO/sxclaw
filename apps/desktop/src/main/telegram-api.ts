export interface TelegramUser {
  readonly id: number
  readonly isBot: boolean
  readonly username: string | undefined
  readonly firstName: string
}

export interface TelegramChat {
  readonly id: number
  readonly type: string
  readonly title: string | undefined
}

export interface TelegramMessage {
  readonly messageId: number
  readonly date: number
  readonly text: string | undefined
  readonly from: TelegramUser | undefined
  readonly chat: TelegramChat
}

export interface TelegramUpdate {
  readonly updateId: number
  readonly message: TelegramMessage | undefined
}

export interface TelegramApiOptions {
  readonly fetchImpl?: typeof fetch
  readonly apiRoot?: string
}

const TELEGRAM_API_ROOT = 'https://api.telegram.org'

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined

const asNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined

const parseUser = (value: unknown): TelegramUser | undefined => {
  const record = asRecord(value)
  const id = asNumber(record?.id)
  const firstName = asString(record?.first_name)
  if (record === undefined || id === undefined || firstName === undefined) return undefined
  return {
    id,
    isBot: record.is_bot === true,
    username: asString(record.username),
    firstName
  }
}

const parseChat = (value: unknown): TelegramChat | undefined => {
  const record = asRecord(value)
  const id = asNumber(record?.id)
  const type = asString(record?.type)
  if (record === undefined || id === undefined || type === undefined) return undefined
  return {
    id,
    type,
    title: asString(record.title)
  }
}

const parseMessage = (value: unknown): TelegramMessage | undefined => {
  const record = asRecord(value)
  const messageId = asNumber(record?.message_id)
  const date = asNumber(record?.date)
  const chat = parseChat(record?.chat)
  if (record === undefined || messageId === undefined || date === undefined || chat === undefined) {
    return undefined
  }
  return {
    messageId,
    date,
    text: asString(record.text),
    from: parseUser(record.from),
    chat
  }
}

export class TelegramApiError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'TelegramApiError'
    this.code = code
  }
}

export class TelegramApi {
  readonly #fetch: typeof fetch
  readonly #apiRoot: string

  constructor(options: TelegramApiOptions = {}) {
    this.#fetch = options.fetchImpl ?? fetch
    this.#apiRoot = options.apiRoot ?? TELEGRAM_API_ROOT
  }

  async getMe(token: string, signal?: AbortSignal): Promise<TelegramUser> {
    const payload = await this.#call(token, 'getMe', {}, signal)
    const user = parseUser(payload)
    if (user === undefined || !user.isBot) {
      throw new TelegramApiError('E-TELEGRAM-BOT', 'Telegram did not return a bot account for that token.')
    }
    return user
  }

  async deleteWebhook(token: string, signal?: AbortSignal): Promise<void> {
    await this.#call(token, 'deleteWebhook', { drop_pending_updates: false }, signal)
  }

  async getUpdates(
    token: string,
    offset: number,
    timeoutSec: number,
    signal?: AbortSignal
  ): Promise<readonly TelegramUpdate[]> {
    const payload = await this.#call(token, 'getUpdates', {
      offset,
      timeout: timeoutSec,
      allowed_updates: ['message']
    }, signal)
    if (!Array.isArray(payload)) return []
    const updates: TelegramUpdate[] = []
    for (const item of payload) {
      const record = asRecord(item)
      const updateId = asNumber(record?.update_id)
      if (record === undefined || updateId === undefined) continue
      updates.push({
        updateId,
        message: parseMessage(record.message)
      })
    }
    return updates
  }

  async sendMessage(
    token: string,
    chatId: string,
    text: string,
    signal?: AbortSignal
  ): Promise<void> {
    await this.#call(token, 'sendMessage', {
      chat_id: chatId,
      text: text.slice(0, 4_000)
    }, signal)
  }

  async #call(
    token: string,
    method: string,
    body: Readonly<Record<string, unknown>>,
    signal?: AbortSignal
  ): Promise<unknown> {
    if (!/^\d{5,12}:[A-Za-z0-9_-]{30,}$/u.test(token)) {
      throw new TelegramApiError('E-TELEGRAM-TOKEN', 'The Telegram bot token is invalid.')
    }
    let response: Response
    try {
      response = await this.#fetch(`${this.#apiRoot}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: signal ?? null,
        redirect: 'error'
      })
    } catch (error) {
      if (signal?.aborted === true) throw error
      throw new TelegramApiError('E-TELEGRAM-NETWORK', 'Telegram could not be reached.')
    }

    let parsed: unknown
    try {
      parsed = await response.json()
    } catch {
      throw new TelegramApiError('E-TELEGRAM-RESPONSE', 'Telegram returned an unreadable response.')
    }
    const record = asRecord(parsed)
    if (record?.ok !== true) {
      const description = asString(record?.description) ?? 'Telegram rejected the request.'
      if (response.status === 401 || description.toLowerCase().includes('unauthorized')) {
        throw new TelegramApiError('E-TELEGRAM-UNAUTHORIZED', 'Telegram rejected the bot token.')
      }
      throw new TelegramApiError('E-TELEGRAM-API', description.slice(0, 2_000))
    }
    return record.result
  }
}
