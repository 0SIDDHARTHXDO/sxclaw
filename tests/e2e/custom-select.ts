import { expect, type Locator, type Page } from 'playwright/test'

/** Exercises the real custom listbox rather than native selectOption or state injection. */
export async function chooseCustomOption(page: Page, trigger: Locator, value: string): Promise<void> {
  await trigger.click()
  const popup = page.locator('[data-ap-dropdown-popup="true"]:not([aria-hidden="true"])')
  await expect(popup).toBeVisible()
  const matches = popup.locator(`[role="option"][data-value=${JSON.stringify(value)}]`)
  await expect(matches).toHaveCount(1)
  await expect(matches).not.toHaveAttribute('aria-disabled', 'true')
  await matches.click()
  await expect(trigger).toHaveAttribute('data-value', value)
}
