import { describe, expect, it } from 'vitest'
import {
  DESIGNER_ADAPTERS,
  DESIGNER_FRAMEWORK_CANDIDATES,
  designerAdapterForPath,
  designerExtensions,
  detectDesignerBlockers,
  webHtmlAdapter
} from './designer-adapters'

const SOURCE = `<!doctype html><html><head><script>not previewed</script></head><body><h1 id="title">Hello</h1><p>Copy</p></body></html>`

describe('designer adapter registry', () => {
  it('selects the web adapter by extension and refuses unknown formats', () => {
    expect(designerAdapterForPath('index.html')).toBe(webHtmlAdapter)
    expect(designerAdapterForPath('pages/About.HTM')).toBe(webHtmlAdapter)
    expect(designerAdapterForPath('MainWindow.xaml')).toBeNull()
    expect(designerAdapterForPath('notes.txt')).toBeNull()
    expect(designerExtensions()).toEqual(['.html', '.htm'])
    expect(DESIGNER_ADAPTERS).toEqual([webHtmlAdapter])
  })

  it('round-trips an edit through the model-erased adapter surface', () => {
    const model = webHtmlAdapter.parse(SOURCE)
    expect(webHtmlAdapter.describe(model, SOURCE).sourceMode).toBe('editable')
    const edited = webHtmlAdapter.apply(SOURCE, model, {
      kind: 'text',
      componentId: webHtmlAdapter.describe(model, SOURCE).components.find((component) => component.tag === 'h1')?.id ?? '',
      value: 'Changed'
    })
    expect(edited).toContain('<h1 id="title">Changed</h1>')
    const rendered = webHtmlAdapter.render(webHtmlAdapter.parse(edited), {
      baseHref: '/',
      revision: 'a'.repeat(64)
    })
    expect(rendered).toContain('data-sxclaw-id=')
    expect(rendered).not.toContain('not previewed')
  })

  it('reports only detected unsupported frameworks, with honest blocker text', () => {
    expect(detectDesignerBlockers(['README.md', 'app.ts'])).toEqual([])
    expect(detectDesignerBlockers(['MainForm.Designer.cs'])).toEqual([
      DESIGNER_FRAMEWORK_CANDIDATES.find((candidate) => candidate.id === 'winforms')?.blocker
    ])
    expect(detectDesignerBlockers(['MainWindow.xaml'])).toHaveLength(1)
    expect(detectDesignerBlockers(['mainwindow.ui'])).toHaveLength(1)
    expect(detectDesignerBlockers(['AndroidManifest.xml', 'activity_main.xml'])).toHaveLength(1)
    expect(detectDesignerBlockers(['notes.xaml.bak'])).toHaveLength(0)
  })
})
