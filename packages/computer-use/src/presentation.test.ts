import { describe, it, expect } from 'vitest'
import {
  buildDeck,
  inspectDeck,
  findUntraceableFigures,
  type DeckSpec,
  type SlideSpec,
  type ValueProvenance
} from './presentation'
import {
  OpcPackage,
  CONTENT_TYPES,
  XML_DECLARATION,
  REL_TYPES,
  buildRelationships,
  relsPathFor,
  SLIDE_WIDTH_EMU,
  SLIDE_HEIGHT_EMU
} from './ooxml'

// TEST-ONLY: fences presentation.ts — the §46.16/§47 PowerPoint (.pptx)
// CONSTRUCTION + round-trip INSPECTION + number-TRACEABILITY module (a NEW
// dimension vs the demonstration/verification/router picks). presentation.ts
// imports only ./ooxml (fflate pure-JS zip + xml-lite) and ./xml-lite — fully
// pure, deterministic (bar package timestamps), node-safe. ooxml is used LIVE
// as a collaborator here (crafting fixture packages + reading slide-size EMUs),
// never re-fenced. No source change. Covers buildDeck (0-slide throw, content
// warnings, byte-identical image dedup), inspectDeck (build->inspect round-trip
// for title/subtitle/bullets/table/notes/image+chart counts/size, malformed
// containers, missing/empty presentation, per-shape overflow), and
// findUntraceableFigures (figure<->provenance matching by value OR label, table
// digit-cells, empty-source flags, the source-appendix exemption).

function slide(overrides: Partial<SlideSpec> = {}): SlideSpec {
  return { title: 'T', ...overrides }
}

function deck(overrides: Partial<DeckSpec> = {}): DeckSpec {
  return { title: 'Deck', author: 'Tester', slides: [slide()], ...overrides }
}

function prov(overrides: Partial<ValueProvenance> = {}): ValueProvenance {
  return { label: 'L', value: 'V', source: 'S', ...overrides }
}
function img(png: Uint8Array): NonNullable<SlideSpec['image']> {
  return { png, widthInches: 3, heightInches: 2, altText: 'img' }
}

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const PNG_B = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])

const THREE_SLIDE_DECK: DeckSpec = {
  title: 'Quarterly',
  author: 'Analytics',
  slides: [
    { title: 'Overview', subtitle: 'FY24 Review', bullets: ['Point A', 'Point B'], notes: 'Note one' },
    {
      title: 'Metrics',
      metrics: [{ label: 'Revenue', value: '42' }],
      provenance: [{ label: 'Revenue', value: '42', source: 'Q3!B2' }],
      table: { headers: ['Item', 'Amount'], rows: [[{ text: 'Revenue' }, { text: '42' }]] }
    },
    { title: 'Chart', image: { png: PNG, widthInches: 4, heightInches: 3, altText: 'A chart' } }
  ]
}

const built = buildDeck(THREE_SLIDE_DECK)
const roundTrip = inspectDeck(built.bytes)
// Craft a minimal valid presentation via the real OPC writer so inspectDeck's
// per-shape geometry check can be exercised with a Body shape that overflows
// the slide canvas — something buildDeck's bounded layout never produces.
function craftDeckWithBodyExtent(cx: number, cy: number): Uint8Array {
  const ns =
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
  const pkg = new OpcPackage()
  pkg.addText(
    'ppt/presentation.xml',
    `${XML_DECLARATION}<p:presentation ${ns}>` +
      `<p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst>` +
      `<p:sldSz cx="${SLIDE_WIDTH_EMU}" cy="${SLIDE_HEIGHT_EMU}"/></p:presentation>`,
    CONTENT_TYPES.presentations
  )
  pkg.addText(
    relsPathFor('ppt/presentation.xml'),
    buildRelationships([{ id: 'rId2', type: REL_TYPES.slide, target: 'slides/slide1.xml' }]),
    CONTENT_TYPES.rels
  )
  pkg.addText(
    'ppt/slides/slide1.xml',
    `${XML_DECLARATION}<p:sld ${ns}><p:cSld><p:spTree>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Body"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm></p:spPr>` +
      `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="l"/><a:r><a:rPr lang="en-US" sz="1600"/><a:t>Too wide</a:t></a:r></a:p></p:txBody>` +
      `</p:sp></p:spTree></p:cSld></p:sld>`,
    CONTENT_TYPES.slide
  )
  pkg.addText(relsPathFor('ppt/slides/slide1.xml'), buildRelationships([]), CONTENT_TYPES.rels)
  return pkg.serialize()
}
describe('buildDeck — structure and content guards', () => {
  it('refuses to build a deck with zero slides', () => {
    expect(() => buildDeck(deck({ slides: [] }))).toThrow('Refusing to build a deck with zero slides.')
  })

  it('emits a real ZIP container and reports the slide count with no spurious warnings', () => {
    const result = buildDeck(deck({ slides: [slide({ bullets: ['only point'] })] }))
    expect(Array.from(result.bytes.subarray(0, 2))).toEqual([0x50, 0x4b])
    expect(result.slideCount).toBe(1)
    expect(result.imageCount).toBe(0)
    expect(result.warnings).toEqual([])
  })

  it('warns about an empty bullet list', () => {
    const result = buildDeck(deck({ slides: [slide({ title: 'Empty', bullets: [] })] }))
    expect(result.warnings).toEqual(['Slide 1 ("Empty") has an empty bullet list.'])
  })

  it('warns about a table with no rows', () => {
    const result = buildDeck(deck({ slides: [slide({ title: 'Bare', table: { headers: ['H'], rows: [] } })] }))
    expect(result.warnings).toEqual(['Slide 1 ("Bare") has a table with no rows.'])
  })

  it('reports both content warnings for a slide that has each, bullets first', () => {
    const result = buildDeck(deck({ slides: [slide({ title: 'Both', bullets: [], table: { headers: ['H'], rows: [] } })] }))
    expect(result.warnings).toEqual([
      'Slide 1 ("Both") has an empty bullet list.',
      'Slide 1 ("Both") has a table with no rows.'
    ])
  })

  it('deduplicates byte-identical images into one media part but keeps distinct ones', () => {
    const same = buildDeck(deck({ slides: [slide({ image: img(PNG) }), slide({ image: img(PNG) })] }))
    expect(same.imageCount).toBe(1)
    const distinct = buildDeck(deck({ slides: [slide({ image: img(PNG) }), slide({ image: img(PNG_B) })] }))
    expect(distinct.imageCount).toBe(2)
  })
})
describe('inspectDeck — build->inspect round-trip fidelity', () => {
  it('reports ok, the slide count, and the slide size read back from the file', () => {
    expect(roundTrip.ok).toBe(true)
    expect(roundTrip.problems).toEqual([])
    expect(roundTrip.slideCount).toBe(3)
    expect(built.slideCount).toBe(3)
    expect(built.imageCount).toBe(1)
    expect(built.warnings).toEqual([])
    expect(roundTrip.slideSizeEmu).toEqual({ width: SLIDE_WIDTH_EMU, height: SLIDE_HEIGHT_EMU })
  })

  it('recovers every slide title', () => {
    expect(roundTrip.slides.map((s) => s.title)).toEqual(['Overview', 'Metrics', 'Chart'])
  })

  it('recovers subtitles, with null where a slide has none', () => {
    expect(roundTrip.slides.map((s) => s.subtitle)).toEqual(['FY24 Review', null, null])
  })

  it('recovers bullet text, including metric value/label lines', () => {
    expect(roundTrip.slides.map((s) => s.bullets)).toEqual([
      ['Point A', 'Point B'],
      ['42', 'Revenue'],
      []
    ])
  })
  it('recovers table row counts and cell values read cell by cell', () => {
    expect(roundTrip.slides.map((s) => s.tableRowCount)).toEqual([0, 2, 0])
    expect(roundTrip.slides.map((s) => s.tableValues)).toEqual([
      [],
      [['Item', 'Amount'], ['Revenue', '42']],
      []
    ])
  })

  it('counts embedded images and charts per slide from the relationships', () => {
    expect(roundTrip.slides.map((s) => s.imageCount)).toEqual([0, 0, 1])
    expect(roundTrip.slides.map((s) => s.chartCount)).toEqual([0, 1, 0])
  })

  it('recovers speaker notes, with null where a slide has none', () => {
    expect(roundTrip.slides.map((s) => s.notes)).toEqual(['Note one', null, null])
  })

  it('finds no overflow or off-canvas shapes in a normally-laid-out deck', () => {
    expect(roundTrip.slides.map((s) => s.overflowShapes)).toEqual([[], [], []])
    expect(roundTrip.slides.map((s) => s.offCanvasShapes)).toEqual([[], [], []])
  })

  it('collects the visible slide text into allText', () => {
    for (const needle of ['Overview', 'Point A', 'Metrics', 'Revenue', '42', 'Item', 'Chart']) {
      expect(roundTrip.allText).toContain(needle)
    }
  })
})
describe('inspectDeck — malformed and non-presentation input', () => {
  it('reports not-ok for bytes that are not a ZIP container', () => {
    const r = inspectDeck(new Uint8Array([1, 2, 3, 4, 5]))
    expect(r.ok).toBe(false)
    expect(r.slideCount).toBe(0)
    expect(r.slides).toEqual([])
    expect(r.problems.some((p) => p.includes('Not a readable OPC/ZIP container'))).toBe(true)
  })

  it('reports a missing presentation part as not a presentation', () => {
    const pkg = new OpcPackage()
    pkg.addText('docProps/core.xml', `${XML_DECLARATION}<x/>`, CONTENT_TYPES.xml)
    const r = inspectDeck(pkg.serialize())
    expect(r.ok).toBe(false)
    expect(r.slideCount).toBe(0)
    expect(r.problems).toEqual(['ppt/presentation.xml is missing — the file is not a presentation.'])
  })

  it('reports a presentation that declares no slides', () => {
    const pkg = new OpcPackage()
    pkg.addText(
      'ppt/presentation.xml',
      `${XML_DECLARATION}<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldSz cx="${SLIDE_WIDTH_EMU}" cy="${SLIDE_HEIGHT_EMU}"/></p:presentation>`,
      CONTENT_TYPES.presentations
    )
    const r = inspectDeck(pkg.serialize())
    expect(r.ok).toBe(false)
    expect(r.slides).toEqual([])
    expect(r.problems).toContain('The presentation declares no slides.')
  })

  it('flags a shape whose extent overflows the slide canvas', () => {
    const r = inspectDeck(craftDeckWithBodyExtent(99999999, 500))
    expect(r.slideCount).toBe(1)
    expect(r.slides.map((s) => s.overflowShapes)).toEqual([['Body (99999999×500 EMU)']])
  })
})
describe('findUntraceableFigures — §46.16 number traceability', () => {
  it('returns nothing for a slide whose figures all trace to a cited source', () => {
    const spec = deck({
      slides: [slide({
        metrics: [{ label: 'Rev', value: '42' }],
        table: { headers: ['H'], rows: [[{ text: '42' }]] },
        provenance: [prov({ label: 'Rev', value: '42', source: 'Q3!B2' })]
      })]
    })
    expect(findUntraceableFigures(spec)).toEqual([])
  })

  it('returns nothing for a slide with no figures and no provenance', () => {
    expect(findUntraceableFigures(deck({ slides: [slide()] }))).toEqual([])
  })

  it('flags a metric value that has no provenance entry', () => {
    const spec = deck({ slides: [slide({ metrics: [{ label: 'Rev', value: '42' }] })] })
    expect(findUntraceableFigures(spec)).toEqual(['slide 1 ("T"): "42" has no provenance entry'])
  })

  it('accepts a figure matched by a provenance value', () => {
    const spec = deck({ slides: [slide({ metrics: [{ label: 'Rev', value: '42' }], provenance: [prov({ value: '42', source: 'x' })] })] })
    expect(findUntraceableFigures(spec)).toEqual([])
  })

  it('accepts a figure matched by a provenance label', () => {
    const spec = deck({ slides: [slide({ metrics: [{ label: 'Rev', value: 'Revenue' }], provenance: [prov({ label: 'Revenue', value: '99', source: 'x' })] })] })
    expect(findUntraceableFigures(spec)).toEqual([])
  })
  it('flags table cells that contain digits but ignores non-numeric cells', () => {
    const spec = deck({ slides: [slide({ table: { headers: ['A', 'B'], rows: [[{ text: '100' }, { text: 'Total' }]] } })] })
    expect(findUntraceableFigures(spec)).toEqual(['slide 1 ("T"): "100" has no provenance entry'])
  })

  it('flags a provenance entry whose source is empty or whitespace', () => {
    const emptySource = deck({ slides: [slide({ metrics: [{ label: 'Rev', value: '5' }], provenance: [prov({ label: 'X', value: '5', source: '' })] })] })
    expect(findUntraceableFigures(emptySource)).toEqual(['slide 1: provenance entry "X" cites no source'])
    const blankSource = deck({ slides: [slide({ metrics: [{ label: 'Rev', value: '5' }], provenance: [prov({ label: 'Y', value: '5', source: '   ' })] })] })
    expect(findUntraceableFigures(blankSource)).toEqual(['slide 1: provenance entry "Y" cites no source'])
  })

  it('exempts a source-appendix slide from figure checks but still flags empty sources', () => {
    const clean = deck({ slides: [slide({ isSourceAppendix: true, table: { headers: ['Range'], rows: [[{ text: 'Q3!B2:B7' }]] }, provenance: [prov({ label: 'Src', value: '', source: 'workbook' })] })] })
    expect(findUntraceableFigures(clean)).toEqual([])
    const bad = deck({ slides: [slide({ isSourceAppendix: true, provenance: [prov({ label: 'Bad', value: 'x', source: '' })] })] })
    expect(findUntraceableFigures(bad)).toEqual(['slide 1: provenance entry "Bad" cites no source'])
  })

  it('numbers slides by position when reporting an untraceable figure', () => {
    const spec = deck({ slides: [slide(), slide({ metrics: [{ label: 'X', value: '7' }] })] })
    expect(findUntraceableFigures(spec)).toEqual(['slide 2 ("T"): "7" has no provenance entry'])
  })
})
