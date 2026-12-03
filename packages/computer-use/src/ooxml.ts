/**
 * OPC (Open Packaging Conventions) container — the ZIP+XML envelope that
 * .pptx, .xlsx and .docx actually are.
 *
 * The engine builds Office documents by construction rather than by driving
 * the GUI (CIDE §46.16: clicking through PowerPoint to place 40 objects is
 * slow and fragile). That makes two things load-bearing:
 *
 *   1. A real writer, so the artifact opens in the real application.
 *   2. A real reader, so verification can parse the artifact back and assert
 *      on its structure. "The writer said ok" is not evidence — Tier A means
 *      we reopened the file and found slide 7's title and its exact numbers.
 *
 * Both live here so pptx/xlsx share one envelope implementation.
 */

import { unzipSync, zipSync } from 'fflate'
import { escapeXmlAttr } from './xml-lite'

export interface OpcPart {
  readonly path: string
  readonly contentType: string
  readonly data: Uint8Array
}

export interface OpcRelationship {
  readonly id: string
  readonly type: string
  readonly target: string
  /** `External` for hyperlinks and other out-of-package targets. */
  readonly targetMode?: 'External'
}

export const REL_TYPES = Object.freeze({
  officeDocument: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  slide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
  slideMaster: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster',
  slideLayout: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  chart: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart',
  package: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package',
  worksheet: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet',
  sharedStrings: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings',
  styles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
  drawing: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing'
})

export const CONTENT_TYPES = Object.freeze({
  rels: 'application/vnd.openxmlformats-package.relationships+xml',
  xml: 'application/xml',
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  presentations: 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
  slide: 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
  slideMaster: 'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml',
  slideLayout: 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml',
  theme: 'application/vnd.openxmlformats-officedocument.theme+xml',
  chart: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
  workbook: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
  worksheet: 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml',
  sharedStrings: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml',
  styles: 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml',
  drawing: 'application/vnd.openxmlformats-officedocument.drawing+xml',
  xlsxEmbedded: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
})

export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

export class OpcPackage {
  readonly #parts = new Map<string, OpcPart>()

  static read(bytes: Uint8Array): OpcPackage {
    const packageInstance = new OpcPackage()
    let entries: Record<string, Uint8Array>
    try {
      entries = unzipSync(bytes)
    } catch (caught) {
      throw new Error(`Not a readable OPC/ZIP container: ${caught instanceof Error ? caught.message : 'invalid archive'}`)
    }
    if (Object.keys(entries).length === 0) {
      throw new Error('OPC container is empty.')
    }
    // Entry names are package-absolute paths; normalise the leading slash so
    // lookups behave the same regardless of which tool produced the file.
    for (const [name, data] of Object.entries(entries)) {
      const path = normalisePartPath(name)
      if (path.length === 0) continue
      packageInstance.#parts.set(path, {
        path,
        contentType: contentTypeForPath(path),
        data
      })
    }
    return packageInstance
  }

  add(part: OpcPart): void {
    this.#parts.set(part.path, { ...part, path: normalisePartPath(part.path) })
  }

  addText(path: string, xml: string, contentType: string): void {
    this.add({ path, contentType, data: new TextEncoder().encode(xml) })
  }

  has(path: string): boolean {
    return this.#parts.has(normalisePartPath(path))
  }

  get(path: string): Uint8Array | null {
    return this.#parts.get(normalisePartPath(path))?.data ?? null
  }

  getText(path: string): string | null {
    const data = this.get(path)
    return data === null ? null : new TextDecoder().decode(data)
  }

  paths(): readonly string[] {
    return [...this.#parts.keys()]
  }

  get partCount(): number {
    return this.#parts.size
  }

  /** Serialise to a real ZIP. [Content_Types].xml is written first by convention. */
  serialize(): Buffer {
    const files: Record<string, Uint8Array> = {}
    files['[Content_Types].xml'] = new TextEncoder().encode(this.#buildContentTypes())
    for (const [path, part] of this.#parts) {
      if (path === '[Content_Types].xml') continue
      files[path] = part.data
    }
    return Buffer.from(zipSync(files, { level: 6 }))
  }

  #buildContentTypes(): string {
    const byExtension = new Map<string, string>([
      ['rels', CONTENT_TYPES.rels],
      ['xml', CONTENT_TYPES.xml]
    ])
    const overrides: string[] = []
    for (const part of this.#parts.values()) {
      if (part.path === '[Content_Types].xml' || part.path.endsWith('.rels')) continue
      const extension = extensionOf(part.path)
      if (extension === 'xml') {
        overrides.push(`<Override PartName="/${part.path}" ContentType="${escapeXmlAttr(part.contentType)}"/>`)
      } else {
        byExtension.set(extension, part.contentType)
      }
    }
    const defaults = [...byExtension.entries()]
      .map(([extension, type]) => `<Default Extension="${escapeXmlAttr(extension)}" ContentType="${escapeXmlAttr(type)}"/>`)
      .join('')
    return `${XML_DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${defaults}${overrides.join('')}</Types>`
  }
}

export function normalisePartPath(path: string): string {
  const trimmed = path.replace(/^\/+/u, '')
  return trimmed
}

export function extensionOf(path: string): string {
  const name = path.split('/').pop() ?? ''
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** Content type for a part read back off disk, so inspection needs no overrides. */
export function contentTypeForPath(path: string): string {
  const extension = extensionOf(path)
  switch (extension) {
    case 'rels':
      return CONTENT_TYPES.rels
    case 'png':
      return CONTENT_TYPES.png
    case 'jpg':
    case 'jpeg':
      return CONTENT_TYPES.jpeg
    case 'gif':
      return CONTENT_TYPES.gif
    default:
      return CONTENT_TYPES.xml
  }
}

/** Build a `.rels` part for a source part. */
export function buildRelationships(relationships: readonly OpcRelationship[]): string {
  const body = relationships
    .map((relationship) => {
      const mode = relationship.targetMode === undefined ? '' : ` TargetMode="${relationship.targetMode}"`
      return `<Relationship Id="${escapeXmlAttr(relationship.id)}" Type="${escapeXmlAttr(relationship.type)}" Target="${escapeXmlAttr(relationship.target)}"${mode}/>`
    })
    .join('')
  return `${XML_DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`
}

/** A relationship id allocator, so no two parts collide. */
export class RelationshipIds {
  #next = 1

  next(): string {
    return `rId${this.#next++}`
  }
}

/**
 * Read a `_rels` part back into structured relationships. Used by the
 * inspectors to walk from a slide to its chart, image or drawing.
 */
export function parseRelationships(xml: string): readonly OpcRelationship[] {
  const relationships: OpcRelationship[] = []
  const pattern = /<Relationship\b([^>]*)\/?>/gu
  for (const match of xml.matchAll(pattern)) {
    const attributes = match[1] ?? ''
    const id = attributeValue(attributes, 'Id')
    const type = attributeValue(attributes, 'Type')
    const target = attributeValue(attributes, 'Target')
    if (id === null || type === null || target === null) continue
    const mode = attributeValue(attributes, 'TargetMode')
    relationships.push(mode === 'External' ? { id, type, target, targetMode: 'External' } : { id, type, target })
  }
  return relationships
}

function attributeValue(attributes: string, name: string): string | null {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'u')
  const match = pattern.exec(attributes)
  if (match === null) return null
  return match[1]?.replace(/&amp;/gu, '&').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"') ?? null
}

/** Resolve a relationship target relative to the part that declares it. */
export function resolveTarget(sourcePart: string, target: string): string {
  if (target.startsWith('/')) return normalisePartPath(target)
  const sourceDirectory = sourcePart.includes('/') ? sourcePart.slice(0, sourcePart.lastIndexOf('/')) : ''
  const segments = (sourceDirectory.length === 0 ? [] : sourceDirectory.split('/')).concat(target.split('/'))
  const resolved: string[] = []
  for (const segment of segments) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') resolved.pop()
    else resolved.push(segment)
  }
  return resolved.join('/')
}

/** The `_rels` part path for a given part, e.g. ppt/slides/slide1.xml → ppt/slides/_rels/slide1.xml.rels */
export function relsPathFor(partPath: string): string {
  const normalised = normalisePartPath(partPath)
  const slash = normalised.lastIndexOf('/')
  if (slash < 0) return `_rels/${normalised}.rels`
  return `${normalised.slice(0, slash)}/_rels/${normalised.slice(slash + 1)}.rels`
}

/**
 * Read a PNG's pixel dimensions from its IHDR chunk without decoding pixels.
 * Needed when placing images in a document: the size is required for the
 * shape extent, and guessing it produces a distorted artifact.
 */
export function readPngSize(bytes: Uint8Array): { readonly width: number; readonly height: number } | null {
  if (bytes.length < 24) return null
  const signature = [0x89, 0x50, 0x4e, 0x47]
  for (let index = 0; index < 4; index++) {
    if (bytes[index] !== signature[index]) return null
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16, false), height: view.getUint32(20, false) }
}

/** English Metric Units — OOXML's fixed-point unit (914400 EMU = 1 inch). */
export const EMU_PER_INCH = 914_400
export const EMU_PER_POINT = 12_700
/** A 16:9 deck's default canvas. */
export const SLIDE_WIDTH_EMU = 12_192_000
export const SLIDE_HEIGHT_EMU = 6_858_000

export function inchesToEmu(inches: number): number {
  return Math.round(inches * EMU_PER_INCH)
}

export function pointsToEmu(points: number): number {
  return Math.round(points * EMU_PER_POINT)
}
