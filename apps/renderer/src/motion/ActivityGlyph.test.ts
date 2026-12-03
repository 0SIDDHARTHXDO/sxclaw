import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ActivityGlyph, type GlyphKind } from './ActivityGlyph'

describe('activity motion graphic wiring', () => {
  it.each<GlyphKind>(['thinking', 'file', 'search', 'patch', 'test', 'verify', 'tool', 'approval', 'error', 'done'])('connects the %s body and its animated parts', kind => {
    const svg = renderToStaticMarkup(createElement(ActivityGlyph, { kind, size: 18 }))
    expect(svg).toContain(`data-glyph="${kind}"`)
    expect(svg).toContain('class="atelier-glyph"')
    expect(svg).toContain('width="18"')
    expect(svg).toContain('<path')
    expect(svg).toContain('aria-hidden="true"')
  })
})
