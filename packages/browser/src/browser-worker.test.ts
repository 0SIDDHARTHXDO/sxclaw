import { describe, expect, it, vi } from 'vitest'
import { BrowserError, BrowserWorker, type BrowserDriver, type DriverPage } from './index'

interface FakePageOptions {
  readonly attributes?: Readonly<Record<string, Readonly<Record<string, string>>>>
  readonly counts?: Readonly<Record<string, number>>
  readonly gotoUrl?: (url: string) => string
}

const createFakeDriver = (options: FakePageOptions = {}): {
  createDriver: () => Promise<BrowserDriver>
  actions: string[]
  closed: () => boolean
} => {
  const actions: string[] = []
  let currentUrl = 'about:blank'
  let closedFlag = false

  const page: DriverPage = {
    async goto(url) {
      actions.push(`goto:${url}`)
      currentUrl = options.gotoUrl?.(url) ?? url
    },
    url: () => currentUrl,
    title: async () => 'Fake page',
    content: async () => '<html><body><h1>Fake</h1><a href="/next">Next</a></body></html>',
    count: async (selector) => options.counts?.[selector] ?? 1,
    getAttribute: async (selector, attribute) => options.attributes?.[selector]?.[attribute] ?? null,
    click: async (selector) => {
      actions.push(`click:${selector}`)
    },
    fill: async (selector, value) => {
      actions.push(`fill:${selector}=${value}`)
    },
    press: async (selector, key) => {
      actions.push(`press:${selector}:${key}`)
    },
    close: async () => {
      closedFlag = true
    }
  }

  return {
    actions,
    closed: () => closedFlag,
    createDriver: async () => ({
      label: 'Fake',
      newPage: async () => page,
      close: async () => {
        closedFlag = true
      }
    })
  }
}

describe('BrowserWorker', () => {
  it('refuses to open anything that is not a public http page', async () => {
    const worker = new BrowserWorker({ createDriver: createFakeDriver().createDriver })

    await expect(worker.open('file:///etc/passwd')).rejects.toMatchObject({ code: 'BLOCKED_URL' })
    await expect(worker.open('http://user:secret@example.com')).rejects.toMatchObject({ code: 'BLOCKED_URL' })
    await expect(worker.open('not a url')).rejects.toMatchObject({ code: 'BLOCKED_URL' })
  })

  it('re-checks the destination after a redirect lands somewhere else', async () => {
    const guardUrl = vi.fn(async (url: string) => {
      if (url.includes('169.254.169.254')) throw new BrowserError('BLOCKED_URL', 'blocked')
    })
    const fake = createFakeDriver({ gotoUrl: () => 'http://169.254.169.254/latest/meta-data' })
    const worker = new BrowserWorker({ createDriver: fake.createDriver, guardUrl })

    await expect(worker.open('https://example.com/start')).rejects.toMatchObject({ code: 'BLOCKED_URL' })
    expect(guardUrl).toHaveBeenCalledTimes(2)
  })

  it('opens a page and reports the snapshot', async () => {
    const fake = createFakeDriver()
    const worker = new BrowserWorker({ createDriver: fake.createDriver })

    const snapshot = await worker.open('https://example.com/docs')

    expect(snapshot).toMatchObject({ url: 'https://example.com/docs', title: 'Fake page' })
    expect(snapshot.html).toContain('<h1>Fake</h1>')
    expect(worker.isOpen).toBe(true)
    expect(fake.actions).toContain('goto:https://example.com/docs')
  })

  it('never types into password or one-time-code fields', async () => {
    const fake = createFakeDriver({
      attributes: {
        '#password': { type: 'password' },
        '#otp': { name: 'one-time-code' },
        '#plain': { type: 'text' }
      }
    })
    const worker = new BrowserWorker({ createDriver: fake.createDriver })
    await worker.open('https://example.com/login')

    await expect(worker.type('#password', 'hunter2')).rejects.toMatchObject({ code: 'FORBIDDEN_FIELD' })
    await expect(worker.type('#otp', '123456')).rejects.toMatchObject({ code: 'FORBIDDEN_FIELD' })
    await worker.type('#plain', 'hello', { submit: true })

    expect(fake.actions).toContain('fill:#plain=hello')
    expect(fake.actions).toContain('press:#plain:Enter')
    expect(fake.actions.some((action) => action.includes('hunter2'))).toBe(false)
  })

  it('refuses ambiguous and missing selectors instead of guessing', async () => {
    const fake = createFakeDriver({ counts: { '.row': 7, '.missing': 0 } })
    const worker = new BrowserWorker({ createDriver: fake.createDriver })
    await worker.open('https://example.com/list')

    await expect(worker.click('.row')).rejects.toMatchObject({ code: 'AMBIGUOUS' })
    await expect(worker.click('.missing')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(fake.actions.some((action) => action.startsWith('click:'))).toBe(false)
  })

  it('requires an open page before acting and closes cleanly', async () => {
    const fake = createFakeDriver()
    const worker = new BrowserWorker({ createDriver: fake.createDriver })

    await expect(worker.read()).rejects.toMatchObject({ code: 'NO_PAGE' })
    await worker.open('https://example.com')
    await worker.close()

    expect(worker.isOpen).toBe(false)
    expect(fake.closed()).toBe(true)
  })
})
