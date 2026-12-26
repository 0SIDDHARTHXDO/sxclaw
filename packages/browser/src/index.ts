import { auditPage, type LayoutSample } from './layout-audit'
export const DEFAULT_BROWSER_TIMEOUT_MS = 20_000
export const MAX_BROWSER_TIMEOUT_MS = 60_000
export const PLAYWRIGHT_INSTALL_HINT =
  'Run "npx playwright install chromium" once to download the browser engine.'

export type BrowserErrorCode =
  | 'UNAVAILABLE'
  | 'BLOCKED_URL'
  | 'NO_PAGE'
  | 'NOT_FOUND'
  | 'AMBIGUOUS'
  | 'FORBIDDEN_FIELD'
  | 'NAVIGATION_FAILED'
  | 'TIMEOUT'
  | 'ABORTED'

export class BrowserError extends Error {
  readonly code: BrowserErrorCode

  constructor(code: BrowserErrorCode, message: string) {
    super(message)
    this.name = 'BrowserError'
    this.code = code
  }
}

/** Minimal page surface the worker needs, so tests can drive it without a real browser. */
export interface DriverPage {
  isolate?(origin:string): Promise<void>
  visible?(selector:string): Promise<boolean>
  faultCount?(): number
  goto(url: string, timeoutMs: number): Promise<void>
  url(): string
  title(): Promise<string>
  content(): Promise<string>
  layout?(signal: AbortSignal): Promise<LayoutSample[]>
  count(selector: string): Promise<number>
  getAttribute(selector: string, attribute: string): Promise<string | null>
  click(selector: string, timeoutMs: number): Promise<void>
  fill(selector: string, value: string, timeoutMs: number): Promise<void>
  press(selector: string, key: string, timeoutMs: number): Promise<void>
  close(): Promise<void>
}

export interface BrowserDriver {
  readonly label: string
  newPage(): Promise<DriverPage>
  close(): Promise<void>
}

export interface BrowserSnapshot {
  readonly url: string
  readonly title: string
  readonly html: string
}

export interface BrowserWorkerOptions {
  /** Injected so the SSRF policy lives in one place and stays testable. */
  readonly guardUrl?: (url: string) => Promise<void>
  readonly createDriver?: () => Promise<BrowserDriver>
  readonly timeoutMs?: number
  readonly headless?: boolean
}

const FORBIDDEN_FIELD_HINT = /pass(word|phrase)|otp|one[-_]?time|cvv|card[-_]?number|secret|token/iu

const defaultGuard = async (url: string): Promise<void> => {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new BrowserError('BLOCKED_URL', 'That is not a valid URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BrowserError('BLOCKED_URL', 'Only http and https pages can be opened')
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new BrowserError('BLOCKED_URL', 'URLs with embedded credentials are refused')
  }
}

/**
 * Creates a Playwright-backed driver. Playwright is imported lazily so the app still runs, and
 * fails with a clear structured error, when the engine has not been downloaded yet.
 *
 * The browser itself runs in its own OS process, so page work never blocks the Electron main
 * thread; only the thin control channel lives here.
 */
export function createPlaywrightDriver(headless = true, localTest = false): () => Promise<BrowserDriver> {
  return async () => {
    let chromium: typeof import('playwright').chromium
    try {
      ;({ chromium } = await import('playwright'))
    } catch {
      throw new BrowserError('UNAVAILABLE', `The browser engine is not installed. ${PLAYWRIGHT_INSTALL_HINT}`)
    }

    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
    try {
      browser = await chromium.launch({ headless })
    } catch {
      // Installed Chromium browsers launch with Playwright's disposable profile.
      for (const channel of ['chrome', 'msedge']) {
        try { browser = await chromium.launch({ channel, headless }); break } catch { /* try the next installed browser */ }
      }
      if (!browser) throw new BrowserError('UNAVAILABLE', `No usable Chromium browser was found. ${PLAYWRIGHT_INSTALL_HINT}`)
    }

    const context = await browser.newContext({
      ...(localTest ? { serviceWorkers: 'block' as const } : {}),
      acceptDownloads: false,
      javaScriptEnabled: true,
      bypassCSP: false
    })

    return {
      label: 'Chromium',
      async newPage(): Promise<DriverPage> {
        const page = await context.newPage()
        let faults = 0
        // Popups are never followed automatically; the agent stays on the page it opened.
        page.on('popup', (popup) => void popup.close().catch(() => undefined))

        return {
          async isolate(origin) {
            if (page.url() !== 'about:blank') throw new BrowserError('BLOCKED_URL','Use a fresh page for a local check')
            page.on('pageerror', () => faults++)
            page.on('response', response => { if (response.status() >= 500) faults++ })
            await context.route('**/*', async route => {
              const url = new URL(route.request().url())
              if (url.origin !== origin || url.username || url.password) return route.abort('blockedbyclient')
              // A redirected request may skip Playwright routing. Keep these test
              // interactions on one origin, including subresources and forms.
              try {
                const response = await route.fetch({ maxRedirects: 0, timeout: 10_000 })
                try {
                  if (response.status() >= 300 && response.status() < 400) {
                    faults++
                    await route.abort('blockedbyclient')
                  } else await route.fulfill({ response })
                } finally { await response.dispose() }
              } catch {
                faults++
                await route.abort('failed').catch(() => undefined)
              }
            })
            await context.routeWebSocket('**/*', socket => socket.close())
          },
          async visible(selector) {
            const locator = page.locator(selector)
            return await locator.count() === 1 && await locator.isVisible()
          },
          faultCount: () => faults,
          async goto(url, timeoutMs) {
            await page.goto(url, { timeout: timeoutMs, waitUntil: 'domcontentloaded' })
          },
          url: () => page.url(),
          title: () => page.title(),
          content: () => page.content(),
          layout: (signal) => auditPage(page, signal),
          count: (selector) => page.locator(selector).count(),
          getAttribute: (selector, attribute) =>
            page.locator(selector).first().getAttribute(attribute, { timeout: 2_000 }),
          click: async (selector, timeoutMs) => {
            await page.locator(selector).first().click({ timeout: timeoutMs })
          },
          fill: async (selector, value, timeoutMs) => {
            await page.locator(selector).first().fill(value, { timeout: timeoutMs })
          },
          press: async (selector, key, timeoutMs) => {
            await page.locator(selector).first().press(key, { timeout: timeoutMs })
          },
          close: async () => {
            await page.close()
          }
        }
      },
      async close() {
        await context.close()
        await browser.close()
      }
    }
  }
}

/**
 * A single, supervised browser session.
 *
 * Guard rails that are not optional: every navigation is policy checked, credential-looking
 * fields can never be typed into by the model, ambiguous selectors are refused instead of
 * guessed, and downloads and popups are disabled.
 */
export class BrowserWorker {
  readonly #createDriver: (localTest?: boolean) => Promise<BrowserDriver>
  readonly #guardUrl: (url: string) => Promise<void>
  readonly #timeoutMs: number
  #driver: BrowserDriver | undefined
  #page: DriverPage | undefined

  constructor(options: BrowserWorkerOptions = {}) {
    this.#createDriver = options.createDriver ?? (local => createPlaywrightDriver(options.headless ?? true, local)())
    this.#guardUrl = options.guardUrl ?? defaultGuard
    this.#timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_BROWSER_TIMEOUT_MS, MAX_BROWSER_TIMEOUT_MS)
  }

  get isOpen(): boolean {
    return this.#page !== undefined
  }

  get currentUrl(): string | null {
    return this.#page?.url() ?? null
  }

  async open(url: string): Promise<BrowserSnapshot> {
    await this.#guardUrl(url)
    const page = await this.#ensurePage()

    try {
      await page.goto(url, this.#timeoutMs)
    } catch {
      throw new BrowserError('NAVIGATION_FAILED', 'The page could not be opened')
    }

    // A redirect can land somewhere the policy forbids, so re-check where we ended up.
    await this.#guardUrl(page.url())
    return this.#snapshot(page)
  }

  /** A new, explicitly approved project test only. Do not reuse a browsing profile. */
  async openLocalTest(url: string): Promise<BrowserSnapshot> {
    const parsed = new URL(url)
    if (this.#page || parsed.protocol !== 'http:' || !parsed.port ||
        !['localhost','127.0.0.1','[::1]'].includes(parsed.hostname) || parsed.username || parsed.password) {
      throw new BrowserError('BLOCKED_URL','Local checks need a fresh browser and the project development port.')
    }
    await this.#guardUrl(url)
    const page = await this.#ensurePage(true)
    if (!page.isolate || !page.visible || !page.faultCount) throw new BrowserError('UNAVAILABLE','A guarded local test driver is required.')
    await page.isolate(parsed.origin)
    return this.open(url)
  }

  async visible(selector: string) {
    const page = this.#requirePage()
    await this.#guardUrl(page.url())
    return !!(await page.visible?.(selector))
  }

  get faultCount() { return this.#requirePage().faultCount?.() ?? 0 }

  async read(): Promise<BrowserSnapshot> {
    const page = this.#requirePage()
    await this.#guardUrl(page.url())
    return this.#snapshot(page)
  }

  /**
   * Count elements matching a selector on the open page. Read-only (never
   * clicks or types), so it is safe to use for verification predicates such as
   * "the login form rendered". Returns 0 when nothing matches rather than
   * throwing, so a missing element reads as "not verified", not an error.
   */
  async matches(selector: string): Promise<number> {
    const page = this.#requirePage()
    await this.#guardUrl(page.url())
    try {
      return await page.count(selector)
    } catch {
      return 0
    }
  }

  async click(selector: string): Promise<BrowserSnapshot> {
    const page = this.#requirePage()
    await this.#requireUnique(page, selector)

    try {
      await page.click(selector, this.#timeoutMs)
    } catch {
      throw new BrowserError('NAVIGATION_FAILED', `Clicking ${selector} failed`)
    }
    await this.#guardUrl(page.url())
    return this.#snapshot(page)
  }

  async type(selector: string, value: string, options: { submit?: boolean } = {}): Promise<BrowserSnapshot> {
    const page = this.#requirePage()
    await this.#requireUnique(page, selector)
    await this.#assertTypableField(page, selector)

    try {
      await page.fill(selector, value, this.#timeoutMs)
      if (options.submit === true) await page.press(selector, 'Enter', this.#timeoutMs)
    } catch (error) {
      if (error instanceof BrowserError) throw error
      throw new BrowserError('NAVIGATION_FAILED', `Typing into ${selector} failed`)
    }
    await this.#guardUrl(page.url())
    return this.#snapshot(page)
  }

  async close(): Promise<void> {
    const page = this.#page
    const driver = this.#driver
    this.#page = undefined
    this.#driver = undefined
    if (page !== undefined) await page.close().catch(() => undefined)
    if (driver !== undefined) await driver.close().catch(() => undefined)
  }

  async #ensurePage(localTest = false): Promise<DriverPage> {
    if (this.#page !== undefined) return this.#page
    const driver = this.#driver ?? (await this.#createDriver(localTest))
    this.#driver = driver
    const page = await driver.newPage()
    this.#page = page
    return page
  }

  async auditLayout(signal: AbortSignal): Promise<LayoutSample[]> {
    const page = this.#requirePage()
    await this.#guardUrl(page.url())
    if (!page.layout) throw Error('This browser cannot inspect responsive layouts.')
    const samples = await page.layout(signal)
    await this.#guardUrl(page.url())
    return samples
  }

  #requirePage(): DriverPage {
    if (this.#page === undefined) {
      throw new BrowserError('NO_PAGE', 'No page is open. Open a URL first.')
    }
    return this.#page
  }

  async #requireUnique(page: DriverPage, selector: string): Promise<void> {
    const count = await page.count(selector)
    if (count === 0) throw new BrowserError('NOT_FOUND', `Nothing on the page matches ${selector}`)
    if (count > 1) {
      throw new BrowserError('AMBIGUOUS', `${selector} matches ${count} elements. Use a more specific selector.`)
    }
  }

  /** Model-generated typing into credential fields is forbidden outright. */
  async #assertTypableField(page: DriverPage, selector: string): Promise<void> {
    const [type, name, id, autocomplete] = await Promise.all([
      page.getAttribute(selector, 'type').catch(() => null),
      page.getAttribute(selector, 'name').catch(() => null),
      page.getAttribute(selector, 'id').catch(() => null),
      page.getAttribute(selector, 'autocomplete').catch(() => null)
    ])

    if ((type ?? '').toLowerCase() === 'password') {
      throw new BrowserError('FORBIDDEN_FIELD', 'Typing into a password field is not allowed')
    }
    for (const attribute of [name, id, autocomplete, selector]) {
      if (attribute !== null && FORBIDDEN_FIELD_HINT.test(attribute)) {
        throw new BrowserError(
          'FORBIDDEN_FIELD',
          'That field looks like a credential or one-time code field, so it must be filled by you'
        )
      }
    }
  }

  async #snapshot(page: DriverPage): Promise<BrowserSnapshot> {
    const [title, html] = await Promise.all([
      page.title().catch(() => ''),
      page.content().catch(() => '')
    ])
    return { url: page.url(), title, html }
  }
}
