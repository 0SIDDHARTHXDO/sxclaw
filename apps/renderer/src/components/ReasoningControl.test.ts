import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ReasoningControl } from './ReasoningControl'
import { ReasoningOverride } from './ReasoningOverride'
import { ModelMenu } from './ModelMenu'

// SSR snapshots inspect actual component output; no browser or provider calls.
describe('custom composer selectors', () => {
  it('unknown reasoning capabilities expose provider default only without native select DOM', () => {
    const markup = renderToStaticMarkup(createElement(ReasoningControl, { value: { mode: 'providerDefault' }, onChange: () => undefined }))
    expect(markup).not.toMatch(/<select\b|<option\b/)
    expect(markup).toContain('provider default')
    expect(markup).not.toContain('Reasoning: high')
    expect(markup).toContain('No reasoning capabilities declared')
  })
  it('supported budget reasoning exposes bounded number input rather than guessed effort', () => {
    const markup = renderToStaticMarkup(createElement(ReasoningControl, { value: { mode: 'budget', budgetTokens: 2048 }, capabilities: { protocol: 'anthropic', modes: ['budget'], minBudgetTokens: 1024, maxBudgetTokens: 8192 }, onChange: () => undefined }))
    expect(markup).toContain('type="number"')
    expect(markup).toContain('min="1024"')
    expect(markup).toContain('max="8192"')
    expect(markup).not.toContain('<select')
  })
  it('override explains declarations are not verification and uses custom controls', () => {
    const markup = renderToStaticMarkup(createElement(ReasoningOverride, { value: { protocol: 'openai', modes: ['effort'], efforts: ['high'] }, onChange: () => undefined }))
    expect(markup).toContain('manual override, not a verified capability')
    expect(markup).toContain('Supported effort values')
    expect(markup).not.toMatch(/<select\b|<option\b/)
  })
  it('model picker identifies the selected cached model instead of provider default', () => {
    const markup = renderToStaticMarkup(createElement(ModelMenu, { models: [{ id: 'p/default', providerId: 'p', label: 'Vendor', model: 'default' }, { id: 'p/second', providerId: 'p', label: 'Vendor', model: 'second' }], selectedId: 'p/second', onSelect: () => undefined, label: 'Choose model' }))
    expect(markup).toContain('data-value="p/second"')
    expect(markup).toContain('class="ap-select-value">Vendor · second</span>')
    expect(markup).not.toContain('Vendor · default')
    expect(markup).not.toMatch(/<select\b|<option\b/)
  })
})
