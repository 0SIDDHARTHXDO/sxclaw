import postcss from 'postcss'
import { describe, expect, it } from 'vitest'
import { motionMedia } from './motion-media'
const compile = async (css: string) => (await postcss([motionMedia()]).process(css, { from: undefined })).css
describe('resolved CSS motion preferences', () => {
  it('gates selectors and pseudo-elements without increasing specificity', async () => {
    const css = await compile('@media (prefers-reduced-motion: reduce) { *, *::before, html, :root[data-theme="dark"] .x { animation: none!important } }')
    expect(css).not.toContain('@media')
    expect(css).toContain(':where(:root[data-motion="reduced"]) *::before')
    expect(css).toContain('html:where([data-motion="reduced"])')
    expect(css).toContain(':root:where([data-motion="reduced"])[data-theme="dark"] .x')
  })
  it('keeps keyframes and unrelated media conditions intact', async () => {
    const css = await compile('@media (prefers-reduced-motion: no-preference) { @keyframes pulse { 50% { opacity:.5 } } @media (hover:hover) { .x {animation:pulse 1s infinite} } }')
    expect(css).toContain('@keyframes pulse { 50%')
    expect(css).toContain('@media (hover:hover)')
    expect(css).toContain(':where(:root[data-motion="full"]) .x')
  })
  it('does not change unrelated styles', async () => {
    const source = '@media (max-width: 600px) { .x {display:none} }'
    expect(await compile(source)).toBe(source)
  })
})
