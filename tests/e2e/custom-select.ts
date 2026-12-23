import { expect, type Locator, type Page } from 'playwright/test'

type Choice = string | { index: number } | { label: string }

async function openList(field: Locator) {
  // A portaled listbox can share the field label once opened.
  const trigger = field.and(field.page().getByRole('button'))
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const id = await trigger.getAttribute('aria-controls')
  if (!id) throw new Error('Open dropdown is missing its listbox reference')
  const list = trigger.page().locator(`[role="listbox"][id=${JSON.stringify(id)}]`)
  await expect(list).toBeVisible()
  return list
}

/** Read choices through the visible popup. The options are portaled, not trigger children. */
export async function dropdownValues(trigger: Locator): Promise<string[]> {
  const list = await openList(trigger)
  const values = await list.getByRole('option').evaluateAll(items => items.map(item => item.getAttribute('data-value')!))
  await trigger.page().keyboard.press('Escape')
  await expect(list).toBeHidden()
  return values
}

/** Supports command menus that reset their value or unmount after the choice. */
export async function pickDropdown(trigger: Locator, choice: Choice): Promise<void> {
  const list = await openList(trigger)
  const option = typeof choice === 'string'
    ? list.locator(`[role="option"][data-value=${JSON.stringify(choice)}]`)
    : 'index' in choice
      ? list.getByRole('option').nth(choice.index)
      : list.getByRole('option', { name: choice.label, exact: true })
  await expect(option).toHaveCount(1)
  await expect(option).not.toHaveAttribute('aria-disabled', 'true')
  await option.click()
  await expect(list).toBeHidden()
}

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
