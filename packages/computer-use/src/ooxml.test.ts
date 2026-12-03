import { describe, it, expect } from 'vitest'
import { zipSync } from 'fflate'
import {
  OpcPackage,
  REL_TYPES,
  CONTENT_TYPES,
  XML_DECLARATION,
  normalisePartPath,
  extensionOf,
  contentTypeForPath,
  buildRelationships,
  parseRelationships,
  RelationshipIds,
  resolveTarget,
  relsPathFor,
  readPngSize,
  EMU_PER_INCH,
  EMU_PER_POINT,
  SLIDE_WIDTH_EMU,
  SLIDE_HEIGHT_EMU,
  inchesToEmu,
  pointsToEmu,
  type OpcRelationship
} from './ooxml'

// TEST-ONLY: fences ooxml.ts — the OPC (Open Packaging Conventions) ZIP+XML
// envelope that .pptx/.xlsx/.docx are built from (a genuinely NEW dimension vs
// prompt.ts's system-prompt assembly). ooxml.ts imports only fflate (pure-JS
// zip) + the already-fenced pure ./xml-lite (escapeXmlAttr, reused LIVE, never
// re-fenced) + node globals (Buffer/TextEncoder/TextDecoder/DataView) → fully
// pure/node-safe. No source change. RULE-A: NO prior ooxml.test.ts;
// presentation.test.ts imports ./ooxml ONLY as a LIVE collaborator (it fences
// presentation.ts's DECK semantics, never ooxml's own unit behaviour), so this
// dedicated suite is not a duplicate — it targets the container/path/relationship/
// EMU/PNG primitives presentation.test.ts never asserts directly. fflate's
// zipSync is used here purely to craft an empty-container fixture.

// A minimal but structurally valid 24-byte PNG: 8-byte signature, the IHDR
// length+tag, then width @ offset 16 and height @ offset 20 (big-endian) —
// exactly the bytes readPngSize inspects.
function pngWith(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  bytes.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width, false)
  view.setUint32(20, height, false)
  return bytes
}
describe('normalisePartPath / extensionOf / contentTypeForPath — path helpers', () => {
  it('strips leading slashes and leaves interior structure intact', () => {
    expect(normalisePartPath('/ppt/slides/slide1.xml')).toBe('ppt/slides/slide1.xml')
    expect(normalisePartPath('///a/b')).toBe('a/b')
    expect(normalisePartPath('already/clean.xml')).toBe('already/clean.xml')
    expect(normalisePartPath('')).toBe('')
  })

  it('extracts a lower-cased file extension, or empty when there is none', () => {
    expect(extensionOf('ppt/slides/slide1.xml')).toBe('xml')
    expect(extensionOf('ppt/media/image1.PNG')).toBe('png')
    expect(extensionOf('archive.tar.gz')).toBe('gz')
    expect(extensionOf('noextension')).toBe('')
    expect(extensionOf('dir.d/file')).toBe('')
  })

  it('maps a part path to the content type it will be read back as', () => {
    expect(contentTypeForPath('a/b/x.rels')).toBe(CONTENT_TYPES.rels)
    expect(contentTypeForPath('ppt/media/i.png')).toBe(CONTENT_TYPES.png)
    expect(contentTypeForPath('ppt/media/i.jpg')).toBe(CONTENT_TYPES.jpeg)
    expect(contentTypeForPath('ppt/media/i.jpeg')).toBe(CONTENT_TYPES.jpeg)
    expect(contentTypeForPath('ppt/media/i.gif')).toBe(CONTENT_TYPES.gif)
    expect(contentTypeForPath('ppt/presentation.xml')).toBe(CONTENT_TYPES.xml)
    expect(contentTypeForPath('weird.bin')).toBe(CONTENT_TYPES.xml)
  })
})
describe('buildRelationships / parseRelationships — round-trip fidelity', () => {
  it('builds a well-formed empty relationships part', () => {
    const xml = buildRelationships([])
    expect(xml.startsWith(XML_DECLARATION)).toBe(true)
    expect(xml).toContain('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">')
    expect(xml).toContain('</Relationships>')
    expect(xml).not.toContain('<Relationship ')
  })

  it('writes an internal relationship without a TargetMode', () => {
    const xml = buildRelationships([{ id: 'rId1', type: REL_TYPES.slide, target: 'slides/slide1.xml' }])
    expect(xml).toContain('<Relationship Id="rId1"')
    expect(xml).toContain('Target="slides/slide1.xml"')
    expect(xml).not.toContain('TargetMode')
  })

  it('marks an external relationship with TargetMode="External"', () => {
    const xml = buildRelationships([
      { id: 'rId9', type: REL_TYPES.image, target: 'https://example.com/x', targetMode: 'External' }
    ])
    expect(xml).toContain('TargetMode="External"')
  })

  it('round-trips ids, types and targets through parseRelationships', () => {
    const rels: OpcRelationship[] = [
      { id: 'rId1', type: REL_TYPES.slide, target: 'slides/slide1.xml' },
      { id: 'rId2', type: REL_TYPES.image, target: '../media/i.png' },
      { id: 'rId3', type: REL_TYPES.chart, target: 'https://host/c', targetMode: 'External' }
    ]
    expect(parseRelationships(buildRelationships(rels))).toEqual(rels)
  })

  it('escapes and recovers special characters in a target', () => {
    const rels: OpcRelationship[] = [{ id: 'rId1', type: REL_TYPES.image, target: 'a&b<c>d"e' }]
    const xml = buildRelationships(rels)
    expect(xml).toContain('&amp;')
    expect(parseRelationships(xml)).toEqual(rels)
  })

  it('skips a Relationship element missing Id, Type or Target', () => {
    const xml = `${XML_DECLARATION}<Relationships><Relationship Id="rId1" Type="t"/><Relationship Id="rId2" Type="t" Target="ok.xml"/></Relationships>`
    expect(parseRelationships(xml).map((r) => r.id)).toEqual(['rId2'])
  })
})
describe('resolveTarget — relationship target resolution', () => {
  it('normalises a package-absolute target', () => {
    expect(resolveTarget('ppt/slides/slide1.xml', '/ppt/media/i.png')).toBe('ppt/media/i.png')
  })

  it('resolves a sibling target against the source directory', () => {
    expect(resolveTarget('ppt/slides/slide1.xml', 'slide2.xml')).toBe('ppt/slides/slide2.xml')
  })

  it('walks .. and . segments', () => {
    expect(resolveTarget('ppt/slides/slide1.xml', '../media/i.png')).toBe('ppt/media/i.png')
    expect(resolveTarget('ppt/presentation.xml', './slides/slide1.xml')).toBe('ppt/slides/slide1.xml')
    expect(resolveTarget('a/b/c/d.xml', '../../x.xml')).toBe('a/x.xml')
  })

  it('handles a source part with no directory', () => {
    expect(resolveTarget('presentation.xml', 'slide.xml')).toBe('slide.xml')
  })
})

describe('relsPathFor — the _rels sidecar path', () => {
  it('places the .rels beside the part in a _rels folder', () => {
    expect(relsPathFor('ppt/slides/slide1.xml')).toBe('ppt/slides/_rels/slide1.xml.rels')
    expect(relsPathFor('ppt/presentation.xml')).toBe('ppt/_rels/presentation.xml.rels')
  })

  it('handles a root-level part with no directory', () => {
    expect(relsPathFor('presentation.xml')).toBe('_rels/presentation.xml.rels')
  })

  it('normalises a leading slash before deriving the path', () => {
    expect(relsPathFor('/ppt/x.xml')).toBe('ppt/_rels/x.xml.rels')
  })
})
describe('RelationshipIds — collision-free id allocation', () => {
  it('allocates sequential rIds starting at 1', () => {
    const ids = new RelationshipIds()
    expect([ids.next(), ids.next(), ids.next()]).toEqual(['rId1', 'rId2', 'rId3'])
  })

  it('keeps separate instances independent', () => {
    const a = new RelationshipIds()
    const b = new RelationshipIds()
    a.next()
    a.next()
    expect(b.next()).toBe('rId1')
  })
})

describe('EMU conversions and canvas constants', () => {
  it('exposes the fixed OOXML unit constants', () => {
    expect(EMU_PER_INCH).toBe(914400)
    expect(EMU_PER_POINT).toBe(12700)
    expect(SLIDE_WIDTH_EMU).toBe(12192000)
    expect(SLIDE_HEIGHT_EMU).toBe(6858000)
  })

  it('converts inches and points to EMU, rounding to whole units', () => {
    expect(inchesToEmu(1)).toBe(914400)
    expect(inchesToEmu(0.5)).toBe(457200)
    expect(inchesToEmu(1 / 3)).toBe(Math.round((1 / 3) * 914400))
    expect(pointsToEmu(1)).toBe(12700)
    expect(pointsToEmu(72)).toBe(914400)
  })

  it('defines a 16:9 default slide canvas', () => {
    expect(SLIDE_WIDTH_EMU * 9).toBe(SLIDE_HEIGHT_EMU * 16)
  })
})

describe('frozen lookup tables', () => {
  it('freezes REL_TYPES and CONTENT_TYPES against mutation', () => {
    expect(Object.isFrozen(REL_TYPES)).toBe(true)
    expect(Object.isFrozen(CONTENT_TYPES)).toBe(true)
  })

  it('exposes the exact XML declaration', () => {
    expect(XML_DECLARATION).toBe('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
  })

  it('carries the canonical relationship and content-type URIs', () => {
    expect(REL_TYPES.slide.endsWith('/slide')).toBe(true)
    expect(CONTENT_TYPES.slide).toContain('presentationml.slide')
  })
})
describe('OpcPackage — parts, queries and add', () => {
  it('starts empty and reports absence for missing parts', () => {
    const pkg = new OpcPackage()
    expect(pkg.partCount).toBe(0)
    expect(pkg.paths()).toEqual([])
    expect(pkg.has('ppt/x.xml')).toBe(false)
    expect(pkg.get('ppt/x.xml')).toBeNull()
    expect(pkg.getText('ppt/x.xml')).toBeNull()
  })

  it('stores a text part and reads it back as the original string', () => {
    const pkg = new OpcPackage()
    pkg.addText('ppt/presentation.xml', '<p:presentation/>', CONTENT_TYPES.presentations)
    expect(pkg.has('ppt/presentation.xml')).toBe(true)
    expect(pkg.partCount).toBe(1)
    expect(pkg.getText('ppt/presentation.xml')).toBe('<p:presentation/>')
    expect(pkg.paths()).toEqual(['ppt/presentation.xml'])
  })

  it('overwrites a part re-added under the same path', () => {
    const pkg = new OpcPackage()
    pkg.addText('a.xml', 'first', CONTENT_TYPES.xml)
    pkg.addText('a.xml', 'second', CONTENT_TYPES.xml)
    expect(pkg.partCount).toBe(1)
    expect(pkg.getText('a.xml')).toBe('second')
  })
})
describe('OpcPackage — serialize → read round-trip', () => {
  it('emits a real ZIP and reads its parts back intact', () => {
    const pkg = new OpcPackage()
    pkg.addText('ppt/presentation.xml', '<p:presentation>café</p:presentation>', CONTENT_TYPES.presentations)
    const bytes = pkg.serialize()
    expect(Array.from(bytes.subarray(0, 2))).toEqual([0x50, 0x4b])
    const read = OpcPackage.read(bytes)
    expect(read.getText('ppt/presentation.xml')).toBe('<p:presentation>café</p:presentation>')
    expect(read.has('[Content_Types].xml')).toBe(true)
  })

  it('generates a [Content_Types].xml with the default extensions and an xml override', () => {
    const pkg = new OpcPackage()
    pkg.addText('ppt/presentation.xml', '<x/>', CONTENT_TYPES.presentations)
    const ct = OpcPackage.read(pkg.serialize()).getText('[Content_Types].xml') ?? ''
    expect(ct).toContain('<Default Extension="rels"')
    expect(ct).toContain('<Default Extension="xml"')
    expect(ct).toContain('<Override PartName="/ppt/presentation.xml"')
  })

  it('normalises a package-absolute path when the container is read back', () => {
    const pkg = new OpcPackage()
    pkg.add({ path: '/ppt/x.xml', contentType: CONTENT_TYPES.xml, data: new Uint8Array([1, 2]) })
    const read = OpcPackage.read(pkg.serialize())
    expect(read.has('ppt/x.xml')).toBe(true)
    expect(read.get('ppt/x.xml')).toEqual(new Uint8Array([1, 2]))
  })

  it('preserves binary parts byte-for-byte and registers their extension', () => {
    const png = pngWith(3, 4)
    const pkg = new OpcPackage()
    pkg.add({ path: 'ppt/media/image1.png', contentType: CONTENT_TYPES.png, data: png })
    const read = OpcPackage.read(pkg.serialize())
    expect(read.get('ppt/media/image1.png')).toEqual(png)
    expect(read.getText('[Content_Types].xml') ?? '').toContain('<Default Extension="png"')
  })

  it('rejects bytes that are not a ZIP archive', () => {
    expect(() => OpcPackage.read(new Uint8Array([1, 2, 3, 4, 5]))).toThrow('Not a readable OPC/ZIP container')
  })

  it('rejects an empty container', () => {
    expect(() => OpcPackage.read(zipSync({}))).toThrow('OPC container is empty.')
  })
})
describe('readPngSize — IHDR pixel dimensions', () => {
  it('reads width and height from a PNG header', () => {
    expect(readPngSize(pngWith(800, 600))).toEqual({ width: 800, height: 600 })
  })

  it('returns null for a buffer that is too short', () => {
    expect(readPngSize(new Uint8Array(10))).toBeNull()
  })

  it('returns null when the PNG signature is wrong', () => {
    const notPng = pngWith(10, 10)
    notPng[0] = 0x00
    expect(readPngSize(notPng)).toBeNull()
  })
})
