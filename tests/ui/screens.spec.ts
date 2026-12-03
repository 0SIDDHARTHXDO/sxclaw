import { expect, test } from 'playwright/test'

const base = 'http://127.0.0.1:4173/tests/ui/screens.html'

async function events(page: import('playwright/test').Page): Promise<Array<{ kind: string; value: unknown }>> {
  return page.evaluate(() => (window as unknown as { screenEvents: Array<{ kind: string; value: unknown }> }).screenEvents)
}

test.describe('mounted PRD screen keyboard contracts', () => {
  test('Files moves, previews, attaches selected rows, and excludes only eligible files', async ({ page }) => {
    await page.goto(`${base}?screen=files`, { waitUntil: 'domcontentloaded' })
    const rows = page.locator('[role="row"][data-file-id]')
    await rows.first().focus()
    await page.keyboard.press('ArrowDown')
    await expect(rows.nth(1)).toBeFocused()
    await page.keyboard.press(' ')
    await page.keyboard.press('Control+Shift+A')
    expect(await events(page)).toEqual([{ kind: 'preview', value: 'Beta' }, { kind: 'attach', value: ['Beta'] }])
    await page.keyboard.press('Delete')
    expect(await events(page)).toHaveLength(3)
    await rows.nth(2).focus()
    await page.keyboard.press('Delete')
    expect(await events(page)).toHaveLength(4)
    expect(await events(page)).toEqual([
      { kind: 'preview', value: 'Beta' }, { kind: 'attach', value: ['Beta'] },
      { kind: 'exclude', value: ['Beta'] }, { kind: 'exclude', value: ['Gamma'] },
    ])
  })

  test('Context J/K, Space, and Ctrl+Shift+A are owned by the mounted list', async ({ page }) => {
    await page.goto(`${base}?screen=context`, { waitUntil: 'domcontentloaded' })
    const rows = page.locator('[role="row"][data-context-id]')
    await rows.first().focus()
    await page.keyboard.press('ArrowDown')
    await expect(rows.nth(1)).toBeFocused()
    await page.keyboard.press(' ')
    await page.keyboard.press('Control+Shift+A')
    expect(await events(page)).toEqual([{ kind: 'preview', value: 'Beta' }, { kind: 'attach', value: ['Beta'] }])
  })

  test('Skills uses one roving row, jumps classes, toggles, and inserts commands', async ({ page }) => {
    await page.goto(`${base}?screen=skills`, { waitUntil: 'domcontentloaded' })
    const rows = page.locator('.ap-skills-group:not([data-skill-group="recent"]) [role="row"][data-skill-id]')
    await expect(rows).toHaveCount(3)
    await expect(page.locator('[role="row"][data-skill-id][tabindex="0"]')).toHaveCount(1)
    await rows.first().focus()
    await page.keyboard.press('ArrowDown')
    await expect(rows.nth(1)).toBeFocused()
    await page.keyboard.press('Alt+ArrowDown')
    await expect(rows.nth(2)).toBeFocused()
    await page.keyboard.press(' ')
    await page.keyboard.press('Control+Enter')
    expect(await events(page)).toEqual([{ kind: 'toggle', value: { id: 'Gamma', next: true } }, { kind: 'insert', value: 'Gamma' }])
  })
})

test.describe('§31 error anatomy card', () => {
  test('renders What/Why/Tried, localized actions, dismiss, and an expandable copyable Details', async ({ page }) => {
    await page.goto(`${base}?screen=error`, { waitUntil: 'domcontentloaded' })
    const card = page.locator('.ap-error')
    // Tone is carried by role + a data attribute, never colour alone (§32).
    await expect(card).toHaveAttribute('role', 'alert')
    await expect(card).toHaveAttribute('data-tone', 'warning') // COMMAND_FAILED is retryable
    await expect(page.locator('.ap-error-what')).toHaveText('Command failed')
    await expect(page.locator('.ap-error-why')).toHaveText('npm run build exited with code 1')
    // What SXCLAW tried
    await expect(page.locator('.ap-error-sec-h')).toHaveText('What SXCLAW tried')
    await expect(page.locator('.ap-error-tried-list li')).toHaveCount(2)
    // The three Next actions, resolved through the active (en) locale in catalog order.
    const buttons = page.locator('.ap-error-btn')
    await expect(buttons).toHaveText(['View output', 'Ask SXCLAW to fix it', 'Run again'])
    // Details is collapsed until asked for; no raw cause is in the DOM yet.
    const toggle = page.locator('.ap-error-showdetails')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(page.locator('.ap-error-raw')).toHaveCount(0)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('.ap-error-raw')).toContainText('exit code 1')
    // The action and the dismiss both fire their callbacks with the stable, locale-free id.
    await buttons.first().click()
    await page.locator('.ap-error-dismiss').click()
    expect(await events(page)).toEqual([{ kind: 'action', value: 'view-output' }, { kind: 'dismiss', value: true }])
  })
})

test('assistant response surface renders production markdown, code and tool rows', async ({ page }) => {
  // Assertions below wait for the mounted application. Font/subresource load is
  // not the readiness signal for these keyboard and rendering journeys.
  await page.goto(`${base}?screen=conversation`, { waitUntil: 'domcontentloaded' })

  // User and assistant are distinct rows with their own authorship; the tool call is a
  // SEPARATE row, not content inside the assistant bubble.
  const user = page.locator('.message-row[data-role="user"]')
  const assistant = page.locator('.message-row[data-role="assistant"]')
  const tool = page.locator('.spine-row[data-role="tool"]')
  await expect(user).toBeVisible()
  await expect(assistant).toBeVisible()
  await expect(tool).toBeVisible()
  await expect(tool.locator('.tool-call-card')).toHaveAttribute('data-status', 'completed')
  await expect(assistant.locator('.message-bubble .tool-call-card')).toHaveCount(0)

  // Markdown: heading, list, table and a fenced code block with language label + copy.
  // `##` maps onto the transcript's compact scale (h4) by design.
  await expect(assistant.locator('.message-bubble h4')).toHaveText('Build result')
  await expect(assistant.locator('li')).toHaveCount(3)
  await expect(assistant.locator('table')).toBeVisible()
  await expect(assistant.locator('table th')).toHaveCount(3)
  const code = assistant.locator('.code-block')
  await expect(code.locator('.code-lang')).toHaveText('ts')
  await expect(code).toContainText('export function retry')
  await expect(code.locator('.code-copy')).toBeVisible()
  // No raw markdown syntax leaks into the rendering.
  await expect(assistant.locator('.message-bubble')).not.toContainText('```')
  await expect(assistant.locator('.message-bubble')).not.toContainText('| --- |')
  // Links are real anchors.
  await expect(assistant.locator('a.md-link')).toHaveAttribute('href', 'https://example.com/run')
})
