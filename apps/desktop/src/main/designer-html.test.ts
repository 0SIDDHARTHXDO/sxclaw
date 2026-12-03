import { describe, expect, it } from 'vitest'
import {
  applyDesignerOperation,
  componentModel,
  parseHtmlDocument,
  renderDesignerPreview
} from './designer-html'

const SOURCE = `<!doctype html>
<html lang="en">
<head>
  <title>Designer fixture</title>
  <link rel="stylesheet" href="./styles.css" />
  <script>window.secret = 'project code'</script>
</head>
<body>
  <main id="app" class="shell">
    <h1 id="title">Hello</h1>
    <!-- keep this comment -->
    <button id="go" class="btn" onclick="alert('x')" style="color: red;">Go</button>
    <p>Mixed <strong>content</strong> stays intact.</p>
  </main>
</body>
</html>
`

describe('designer HTML subset', () => {
  it('builds a source-spanned hierarchy and reports mixed content as non-text-editable', () => {
    const model = parseHtmlDocument(SOURCE)
    expect(model.sourceMode).toBe('editable')
    expect(model.body).not.toBeNull()
    const components = componentModel(model)
    const h1 = components.components.find((component) => component.label === 'h1#title')
    const button = components.components.find((component) => component.tag === 'button')
    expect(h1?.text).toBe('Hello')
    expect(h1?.properties.find((property) => property.kind === 'text')?.editable).toBe(true)
    expect(button?.attributes['onclick']).toBe("alert('x')")
    expect(button?.properties.find((property) => property.key === 'text')?.editable).toBe(true)
    const mixed = components.components.find((component) => component.tag === 'p')
    expect(mixed?.text).toBe('Mixed ')
    expect(mixed?.properties.find((property) => property.kind === 'text')?.editable).toBe(false)
  })

  it('edits only the selected text and preserves comments, attributes and unrelated markup', () => {
    const model = parseHtmlDocument(SOURCE)
    const components = componentModel(model)
    const h1 = components.components.find((component) => component.label === 'h1#title')
    expect(h1).toBeDefined()
    const next = applyDesignerOperation(SOURCE, model, { kind: 'text', componentId: h1?.id ?? '', value: 'Welcome & <safe>' })
    expect(next).toContain('<h1 id="title">Welcome &amp; &lt;safe&gt;</h1>')
    expect(next).toContain('<!-- keep this comment -->')
    expect(next).toContain('onclick="alert(\'x\')"')
    expect(next).toContain('<p>Mixed <strong>content</strong> stays intact.</p>')
  })

  it('adds/updates/removes inline style declarations without touching other styles', () => {
    const model = parseHtmlDocument(SOURCE)
    const button = componentModel(model).components.find((component) => component.tag === 'button')
    expect(button).toBeDefined()
    const updated = applyDesignerOperation(SOURCE, model, {
      kind: 'style', componentId: button?.id ?? '', property: 'background-color', value: 'rgb(1, 2, 3)'
    })
    expect(updated).toContain('style="color: red; background-color: rgb(1, 2, 3);"')
    const model2 = parseHtmlDocument(updated)
    const button2 = componentModel(model2).components.find((component) => component.tag === 'button')
    const removed = applyDesignerOperation(updated, model2, {
      kind: 'style', componentId: button2?.id ?? '', property: 'color', value: ''
    })
    expect(removed).toContain('style="background-color: rgb(1, 2, 3);"')
    expect(removed).not.toContain('color: red')
  })

  it('updates attributes and inserts only inside an editable container', () => {
    const model = parseHtmlDocument(SOURCE)
    const main = componentModel(model).components.find((component) => component.tag === 'main')
    const h1 = componentModel(model).components.find((component) => component.label === 'h1#title')
    expect(main).toBeDefined()
    const attribute = applyDesignerOperation(SOURCE, model, {
      kind: 'attribute', componentId: h1?.id ?? '', name: 'class', value: 'headline'
    })
    expect(attribute).toContain('<h1 id="title" class="headline">Hello</h1>')
    const inserted = applyDesignerOperation(attribute, parseHtmlDocument(attribute), {
      kind: 'insert', parentId: main?.id ?? '', tag: 'p', text: 'New copy'
    })
    expect(inserted).toContain('<p>New copy</p>')
    expect(inserted.indexOf('<p>New copy</p>')).toBeGreaterThan(inserted.indexOf('<main'))
  })

  it('renders a script-free isolated preview with ids, source styles and the bridge', () => {
    const model = parseHtmlDocument(SOURCE)
    const preview = renderDesignerPreview(model, { baseHref: '/', revision: 'a'.repeat(64) })
    expect(preview).not.toContain('window.secret')
    expect(preview).not.toContain('onclick=')
    expect(preview).toContain('data-sxclaw-id=')
    expect(preview).toContain('/__sxclaw_designer__/bridge.js')
    expect(preview).toContain('Content-Security-Policy')
    expect(preview).toContain('<base href="/"')
    expect(preview).toContain('id="title"')
    expect(preview).toContain('Mixed ')
  })

  it('marks malformed markup read-only and refuses source edits', () => {
    const broken = '<div><span>unclosed</div>'
    const model = parseHtmlDocument(broken)
    expect(model.sourceMode).toBe('read-only')
    expect(model.diagnostics.some((diagnostic) => diagnostic.severity === 'error')).toBe(true)
    expect(() => applyDesignerOperation(broken, model, { kind: 'text', componentId: 'n1', value: 'x' }))
      .toThrow(/not well-formed/u)
  })
})
