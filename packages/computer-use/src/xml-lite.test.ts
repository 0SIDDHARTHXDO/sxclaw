import { describe, it, expect } from 'vitest'
import {
  escapeXmlText,
  escapeXmlAttr,
  decodeEntities,
  parseXml,
  tryParseXml,
  localNameOf,
  attrOf,
  childrenNamed,
  childNamed,
  findDescendant,
  findAllDescendants,
  textOf,
  collectText,
} from './xml-lite'

const DOC = `<?xml version="1.0" encoding="UTF-8"?>
<!-- top comment -->
<c:chart xmlns:c="urn:chart" version="2">
  <c:title id="t1">Hello &amp; &#87;orld</c:title>
  <c:empty/>
  <c:series>
    <c:pt idx="0"><c:v>10</c:v></c:pt>
    <c:pt idx="1"><c:v>20</c:v></c:pt>
  </c:series>
  <c:note><![CDATA[<raw> & <b>not parsed</b>]]></c:note>
</c:chart>`

describe('escapeXmlText', () => {
  it('escapes the three text-sensitive characters', () => {
    expect(escapeXmlText('a & b < c > d')).toBe('a &amp; b &lt; c &gt; d')
  })

  it('leaves quotes and apostrophes untouched', () => {
    expect(escapeXmlText('quotes " and \' stay')).toBe('quotes " and \' stay')
  })
})

describe('escapeXmlAttr', () => {
  it('escapes ampersand, angle brackets and the double quote', () => {
    expect(escapeXmlAttr('a & b < c > "d"')).toBe('a &amp; b &lt; c &gt; &quot;d&quot;')
  })

  it('leaves the apostrophe untouched', () => {
    expect(escapeXmlAttr("apos ' stays")).toBe("apos ' stays")
  })
})
describe('decodeEntities', () => {
  it('returns the input untouched when there is no ampersand', () => {
    expect(decodeEntities('no entities here')).toBe('no entities here')
  })

  it('decodes the five named entities', () => {
    expect(decodeEntities('a &amp; b')).toBe('a & b')
    expect(decodeEntities('&lt;&gt;&quot;&apos;')).toBe('<>"\'')
  })

  it('decodes decimal numeric references', () => {
    expect(decodeEntities('&#65;&#66;')).toBe('AB')
  })

  it('decodes hex numeric references in either case', () => {
    expect(decodeEntities('&#x41;&#X42;')).toBe('AB')
  })

  it('decodes astral (surrogate-pair) code points', () => {
    expect(decodeEntities('&#x1F600;')).toBe(String.fromCodePoint(0x1f600))
  })

  it('leaves an unknown named entity in place', () => {
    expect(decodeEntities('&nbsp;')).toBe('&nbsp;')
  })

  it('leaves an out-of-range numeric reference in place', () => {
    expect(decodeEntities('&#x110000;')).toBe('&#x110000;')
  })

  it('leaves a bare ampersand with no valid entity in place', () => {
    expect(decodeEntities('AT&T rocks')).toBe('AT&T rocks')
  })
})

describe('localNameOf', () => {
  it('strips a namespace prefix', () => {
    expect(localNameOf('c:ser')).toBe('ser')
  })

  it('returns an unprefixed name unchanged', () => {
    expect(localNameOf('ser')).toBe('ser')
  })

  it('strips only the first colon', () => {
    expect(localNameOf('a:b:c')).toBe('b:c')
  })
})
describe('parseXml — structure', () => {
  const root = parseXml(DOC)

  it('skips the declaration and leading comment to reach the root element', () => {
    expect(root.name).toBe('c:chart')
    expect(root.localName).toBe('chart')
  })

  it('keeps the qualified name but exposes a stripped local name', () => {
    const title = childNamed(root, 'title')
    expect(title?.name).toBe('c:title')
    expect(title?.localName).toBe('title')
  })

  it('reads attributes, including namespace declarations', () => {
    expect(root.attributes['xmlns:c']).toBe('urn:chart')
    expect(attrOf(root, 'version')).toBe('2')
    expect(attrOf(root, 'missing')).toBeNull()
  })

  it('decodes named and numeric entities inside element text', () => {
    expect(childNamed(root, 'title')?.text).toBe('Hello & World')
  })

  it('treats a self-closing tag as an empty childless element', () => {
    const empty = childNamed(root, 'empty')
    expect(empty?.children).toHaveLength(0)
    expect(empty?.text).toBe('')
  })

  it('keeps CDATA raw — neither entity-decoded nor parsed as markup', () => {
    expect(childNamed(root, 'note')?.text).toBe('<raw> & <b>not parsed</b>')
  })

  it('collects every leaf text in document order', () => {
    expect(collectText(root)).toBe('Hello & World\n10\n20\n<raw> & <b>not parsed</b>')
  })
})
describe('parseXml — error handling and tryParseXml', () => {
  it('throws on an empty or whitespace-only document', () => {
    expect(() => parseXml('')).toThrow()
    expect(() => parseXml('   \n  ')).toThrow()
  })

  it('throws on mismatched tags', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(/Mismatched/u)
  })

  it('throws on an unquoted attribute value', () => {
    expect(() => parseXml('<a x=1/>')).toThrow()
  })

  it('throws on an element that is never closed', () => {
    expect(() => parseXml('<a>')).toThrow(/not closed/u)
  })

  it('tryParseXml swallows the throw and returns null', () => {
    expect(tryParseXml('<a><b></a>')).toBeNull()
    expect(tryParseXml('')).toBeNull()
  })

  it('tryParseXml returns the node for well-formed input', () => {
    expect(tryParseXml('<a/>')?.name).toBe('a')
  })

  it('accepts single-quoted attribute values', () => {
    expect(parseXml("<a x='y'/>").attributes['x']).toBe('y')
  })

  it('decodes entities inside attribute values', () => {
    expect(parseXml('<a x="1 &lt; 2 &amp; 3"/>').attributes['x']).toBe('1 < 2 & 3')
  })

  it('strips a leading UTF-8 BOM before the first tag', () => {
    expect(parseXml('﻿<a/>').name).toBe('a')
  })
})
describe('node query helpers', () => {
  const root = parseXml('<root><ser><v>1</v></ser><ser><v>2</v><v>3</v></ser></root>')

  it('childrenNamed returns every direct child with the local name', () => {
    expect(childrenNamed(root, 'ser')).toHaveLength(2)
    expect(childrenNamed(root, 'v')).toHaveLength(0)
  })

  it('childNamed returns the first match or null', () => {
    expect(childNamed(root, 'ser')?.localName).toBe('ser')
    expect(childNamed(root, 'absent')).toBeNull()
  })

  it('findDescendant does a depth-first search for the first match', () => {
    expect(findDescendant(root, 'v')?.text).toBe('1')
    expect(findDescendant(root, 'absent')).toBeNull()
  })

  it('findAllDescendants gathers every match in document order', () => {
    const values = findAllDescendants(root, 'v').map((node) => node.text)
    expect(values).toEqual(['1', '2', '3'])
  })
})

describe('textOf', () => {
  it('trims the direct text of a leaf element', () => {
    expect(textOf(parseXml('<t>  hi  </t>'))).toBe('hi')
  })

  it('concatenates immediate leaf-child text when the node has children', () => {
    expect(textOf(parseXml('<r><t>Hello</t></r>'))).toBe('Hello')
  })
})
