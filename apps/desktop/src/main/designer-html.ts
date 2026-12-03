/**
 * Session I — a constrained, source-aware HTML document model for the web designer.
 *
 * This is intentionally not a browser DOM round-trip. It parses well-formed HTML
 * into elements with exact source spans, edits only the targeted text/attribute/
 * style span, and reconstructs a SCRIPT-FREE preview document. Malformed or
 * unsupported markup makes the document read-only rather than guessing.
 */

import type {
  DesignerComponent,
  DesignerDiagnostic,
  DesignerOperation,
  DesignerProperty
} from '@openassist/shared-contracts'

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr'
])
const RAW_TAGS = new Set(['script', 'style'])
const PREVIEW_STRIPPED_TAGS = new Set(['script', 'iframe', 'object', 'embed', 'noscript'])
const EDITABLE_TAGS = new Set([
  'html', 'body', 'div', 'main', 'section', 'article', 'header', 'footer', 'nav', 'aside',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'a', 'button', 'img', 'ul', 'ol', 'li',
  'form', 'label', 'input', 'textarea', 'select', 'option', 'table', 'thead', 'tbody', 'tr',
  'td', 'th', 'figure', 'figcaption', 'picture', 'video', 'audio', 'canvas', 'details', 'summary',
  'dl', 'dt', 'dd', 'blockquote', 'pre', 'code', 'strong', 'em', 'small', 'hr', 'br', 'svg'
])
const STYLE_PROPERTIES = new Set([
  'color', 'background-color', 'background', 'font-size', 'font-weight', 'font-style',
  'font-family', 'text-align', 'text-decoration', 'line-height', 'letter-spacing',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'width', 'height', 'min-width', 'max-width', 'min-height', 'max-height',
  'display', 'flex-direction', 'justify-content', 'align-items', 'gap',
  'border', 'border-radius', 'opacity', 'box-shadow', 'overflow'
])
const EDITABLE_ATTRIBUTES = new Set([
  'id', 'class', 'title', 'role', 'alt', 'href', 'src', 'type', 'name', 'placeholder',
  'value', 'aria-label', 'aria-hidden', 'target', 'rel', 'width', 'height'
])
const MAX_ELEMENTS = 500
const MAX_SOURCE_BYTES = 1_048_576

export interface HtmlAttribute {
  readonly name: string
  readonly value: string
  readonly nameStart: number
  readonly nameEnd: number
  readonly valueStart: number
  readonly valueEnd: number
  readonly quote: '"' | "'" | null
}

export interface HtmlText {
  readonly start: number
  readonly end: number
  readonly content: string
}

export interface HtmlElement {
  readonly id: string
  readonly tag: string
  readonly start: number
  readonly openEnd: number
  readonly closeStart: number
  readonly end: number
  readonly selfClosing: boolean
  readonly attributes: readonly HtmlAttribute[]
  readonly children: readonly HtmlElement[]
  /** Direct content in source order (text and elements interleaved). */
  readonly parts: readonly (HtmlText | HtmlElement)[]
  readonly text: HtmlText | null
  /** Raw CSS/JS text between a raw element's open and close tags. */
  readonly rawContent: string | null
  readonly parentId: string | null
  readonly editable: boolean
  readonly readOnlyReason: string | null
}

export interface HtmlDocumentModel {
  readonly elements: readonly HtmlElement[]
  readonly byId: ReadonlyMap<string, HtmlElement>
  readonly roots: readonly HtmlElement[]
  readonly diagnostics: readonly DesignerDiagnostic[]
  readonly sourceMode: 'editable' | 'read-only'
  readonly body: HtmlElement | null
  readonly head: HtmlElement | null
}

interface MutableElement {
  id: string
  tag: string
  start: number
  openEnd: number
  closeStart: number
  end: number
  selfClosing: boolean
  attrs: HtmlAttribute[]
  children: MutableElement[]
  parts: Array<HtmlText | MutableElement>
  parent: MutableElement | null
  text: HtmlText | null
  rawContent: boolean
}

const decoder = (value: string): string => value
  .replace(/&quot;/giu, '"')
  .replace(/&#39;|&apos;/giu, "'")
  .replace(/&lt;/giu, '<')
  .replace(/&gt;/giu, '>')
  .replace(/&nbsp;/giu, ' ')
  .replace(/&amp;/giu, '&')

const escapeText = (value: string): string => value
  .replace(/&/gu, '&amp;')
  .replace(/</gu, '&lt;')
  .replace(/>/gu, '&gt;')

const escapeAttr = (value: string): string => escapeText(value).replace(/"/gu, '&quot;')

const lineAt = (source: string, offset: number): number =>
  source.slice(0, Math.max(0, offset)).split('\n').length

const isNameStart = (char: string | undefined): boolean => char !== undefined && /[A-Za-z]/u.test(char)
const isNameChar = (char: string | undefined): boolean => char !== undefined && /[A-Za-z0-9:_-]/u.test(char)

interface OpenTag {
  readonly tag: string
  readonly end: number
  readonly selfClosing: boolean
  readonly attributes: readonly HtmlAttribute[]
}

/** Parse one start tag including quote-aware attributes. */
export const parseOpenTag = (source: string, start: number): OpenTag | null => {
  let index = start + 1
  if (!isNameStart(source[index])) return null
  const tagStart = index
  while (isNameChar(source[index])) index += 1
  const tag = source.slice(tagStart, index).toLowerCase()
  const attributes: HtmlAttribute[] = []
  let selfClosing = false
  while (index < source.length) {
    while (/\s/u.test(source[index] ?? '')) index += 1
    if (source[index] === '>') {
      index += 1
      return { tag, end: index, selfClosing, attributes }
    }
    if (source[index] === '/' && source[index + 1] === '>') {
      selfClosing = true
      index += 2
      return { tag, end: index, selfClosing, attributes }
    }
    if (source[index] === '/') {
      index += 1
      continue
    }
    if (!isNameStart(source[index])) {
      // A malformed attribute name: stop at the next '>' so the caller can mark
      // the document unsupported instead of inventing a tag boundary.
      const next = source.indexOf('>', index)
      if (next === -1) return null
      return { tag, end: next + 1, selfClosing, attributes }
    }
    const nameStart = index
    while (isNameChar(source[index]) || source[index] === '.') index += 1
    const name = source.slice(nameStart, index).toLowerCase()
    while (/\s/u.test(source[index] ?? '')) index += 1
    let value = ''
    let valueStart = index
    let valueEnd = index
    let quote: '"' | "'" | null = null
    if (source[index] === '=') {
      index += 1
      while (/\s/u.test(source[index] ?? '')) index += 1
      const first = source[index]
      if (first === '"' || first === "'") {
        quote = first
        index += 1
        valueStart = index
        while (index < source.length && source[index] !== quote) index += 1
        valueEnd = index
        value = source.slice(valueStart, valueEnd)
        if (source[index] === quote) index += 1
      } else {
        valueStart = index
        while (index < source.length && !/[\s>]/u.test(source[index] ?? '')) index += 1
        valueEnd = index
        value = source.slice(valueStart, valueEnd)
      }
    }
    attributes.push({ name, value: decoder(value), nameStart, nameEnd: nameStart + name.length, valueStart, valueEnd, quote })
  }
  return null
}

const findRawClose = (source: string, tag: string, from: number): { start: number; end: number } | null => {
  const pattern = new RegExp(`</${tag}\\s*>`, 'giu')
  pattern.lastIndex = from
  const match = pattern.exec(source)
  return match === null ? null : { start: match.index, end: match.index + match[0].length }
}

/**
 * Parse a well-formed-enough HTML subset with source spans.
 * Any mismatched/unclosed tag is an error and makes the document read-only.
 */
export const parseHtmlDocument = (source: string): HtmlDocumentModel => {
  const diagnostics: DesignerDiagnostic[] = []
  const roots: MutableElement[] = []
  const stack: MutableElement[] = []
  const all: MutableElement[] = []
  let index = 0
  let serial = 0
  let failed = Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES

  const attach = (element: MutableElement): void => {
    element.parent = stack.at(-1) ?? null
    if (element.parent === null) roots.push(element)
    else element.parent.children.push(element)
    if (element.parent !== null) element.parent.parts.push(element)
    all.push(element)
  }

  while (index < source.length) {
    if (all.length >= MAX_ELEMENTS) {
      diagnostics.push({ severity: 'error', message: `The document has more than ${MAX_ELEMENTS} elements; visual editing is limited to smaller documents.`, line: null })
      failed = true
      break
    }
    if (source.startsWith('<!--', index)) {
      const end = source.indexOf('-->', index + 4)
      index = end === -1 ? source.length : end + 3
      continue
    }
    if (source.startsWith('<!', index) || source.startsWith('<?', index)) {
      const end = source.indexOf('>', index + 2)
      index = end === -1 ? source.length : end + 1
      continue
    }
    if (source.startsWith('</', index)) {
      let cursor = index + 2
      while (/\s/u.test(source[cursor] ?? '')) cursor += 1
      const tagStart = cursor
      while (isNameChar(source[cursor])) cursor += 1
      const tag = source.slice(tagStart, cursor).toLowerCase()
      const end = source.indexOf('>', cursor)
      if (end === -1 || tag.length === 0) {
        diagnostics.push({ severity: 'error', message: 'A closing tag is malformed.', line: lineAt(source, index) })
        failed = true
        break
      }
      const open = stack.at(-1)
      if (open === undefined || open.tag !== tag) {
        diagnostics.push({
          severity: 'error',
          message: open === undefined ? `Unexpected </${tag}> with no open element.` : `Expected </${open.tag}> but found </${tag}>.`,
          line: lineAt(source, index)
        })
        failed = true
      } else {
        open.closeStart = index
        open.end = end + 1
        stack.pop()
      }
      index = end + 1
      continue
    }
    if (source[index] === '<' && isNameStart(source[index + 1])) {
      const parsed = parseOpenTag(source, index)
      if (parsed === null) {
        diagnostics.push({ severity: 'error', message: 'A start tag is malformed.', line: lineAt(source, index) })
        failed = true
        break
      }
      const element: MutableElement = {
        id: `n${serial}`,
        tag: parsed.tag,
        start: index,
        openEnd: parsed.end,
        closeStart: parsed.end,
        end: parsed.end,
        selfClosing: parsed.selfClosing,
        attrs: [...parsed.attributes],
        children: [],
        parts: [],
        parent: null,
        text: null,
        rawContent: RAW_TAGS.has(parsed.tag)
      }
      serial += 1
      attach(element)
      index = parsed.end
      if (element.rawContent) {
        const close = findRawClose(source, element.tag, index)
        if (close === null) {
          diagnostics.push({ severity: 'error', message: `<${element.tag}> is not closed.`, line: lineAt(source, element.start) })
          failed = true
          break
        }
        index = close.end
        element.closeStart = close.start
        element.end = close.end
        continue
      }
      if (VOID_TAGS.has(element.tag) || element.selfClosing) {
        element.end = element.openEnd
      } else {
        stack.push(element)
      }
      continue
    }
    // Text node: only direct text of the current element is retained as an
    // editable "text" property; markup children still render.
    const next = source.indexOf('<', index)
    const end = next === -1 ? source.length : next
    const content = source.slice(index, end)
    const parent = stack.at(-1)
    if (parent !== undefined) {
      const textPart: HtmlText = { start: index, end, content: decoder(content) }
      parent.parts.push(textPart)
      if (parent.text === null && content.trim().length > 0) parent.text = textPart
    }
    index = end
  }

  if (stack.length > 0 && !failed) {
    for (const open of stack) diagnostics.push({ severity: 'error', message: `<${open.tag}> is not closed.`, line: lineAt(source, open.start) })
    failed = true
  }

  const byId = new Map<string, HtmlElement>()
  const freeze = (element: MutableElement): HtmlElement => {
    const children = element.children.map(freeze)
    const parts = element.parts.map((part) => 'tag' in part ? freeze(part) : part)
    const editable = !failed && isElementEditable(element)
    const frozen: HtmlElement = {
      id: element.id,
      tag: element.tag,
      start: element.start,
      openEnd: element.openEnd,
      closeStart: element.closeStart,
      end: element.end,
      selfClosing: element.selfClosing,
      attributes: element.attrs,
      children,
      parts,
      text: element.text,
      rawContent: element.rawContent ? source.slice(element.openEnd, element.closeStart) : null,
      parentId: element.parent?.id ?? null,
      editable,
      readOnlyReason: editable ? null : failed ? 'The document is not well-formed enough for safe source editing.' : `${element.tag} is preserved but not editable in this subset.`
    }
    byId.set(frozen.id, frozen)
    return frozen
  }
  const frozenRoots = roots.map(freeze)

  if (!failed) {
    for (const element of all) {
      if (PREVIEW_STRIPPED_TAGS.has(element.tag)) {
        diagnostics.push({ severity: 'warning', message: `<${element.tag}> was removed from the designer preview; source is unchanged.`, line: lineAt(source, element.start) })
      }
    }
  }

  const findTag = (tag: string): HtmlElement | null => {
    for (const element of byId.values()) if (element.tag === tag) return element
    return null
  }
  return {
    elements: [...byId.values()],
    byId,
    roots: frozenRoots,
    diagnostics,
    sourceMode: failed ? 'read-only' : 'editable',
    body: findTag('body'),
    head: findTag('head')
  }
}

const isElementEditable = (element: MutableElement): boolean => {
  if (!EDITABLE_TAGS.has(element.tag)) return false
  let parent = element.parent
  while (parent !== null) {
    if (!EDITABLE_TAGS.has(parent.tag)) return false
    parent = parent.parent
  }
  return true
}

const attribute = (element: HtmlElement, name: string): HtmlAttribute | undefined =>
  element.attributes.find((candidate) => candidate.name === name)

const elementLabel = (element: HtmlElement): string => {
  const id = attribute(element, 'id')?.value
  const className = attribute(element, 'class')?.value.trim().split(/\s+/u).filter(Boolean).slice(0, 2).join('.')
  const suffix = id !== undefined && id.length > 0 ? `#${id}` : className !== undefined && className.length > 0 ? `.${className}` : ''
  return `${element.tag}${suffix}`.slice(0, 160)
}

const styleDeclarations = (raw: string): Array<{ name: string; value: string }> => {
  const declarations: Array<{ name: string; value: string }> = []
  let part = ''
  let quote: string | null = null
  let depth = 0
  const flush = (): void => {
    const trimmed = part.trim()
    part = ''
    if (trimmed.length === 0) return
    const colon = trimmed.indexOf(':')
    if (colon <= 0) return
    const name = trimmed.slice(0, colon).trim().toLowerCase()
    const value = trimmed.slice(colon + 1).trim()
    if (/^[a-z-]+$/u.test(name) && value.length > 0) declarations.push({ name, value })
  }
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index] ?? ''
    if (quote !== null) {
      if (char === quote) quote = null
      part += char
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      part += char
    } else if (char === '(') {
      depth += 1
      part += char
    } else if (char === ')') {
      depth = Math.max(0, depth - 1)
      part += char
    } else if (char === ';' && depth === 0) {
      flush()
    } else {
      part += char
    }
  }
  flush()
  return declarations
}

const propertiesFor = (element: HtmlElement): DesignerProperty[] => {
  const properties: DesignerProperty[] = []
  const editableReason = element.editable ? null : element.readOnlyReason
  const canEditText = element.editable && !VOID_TAGS.has(element.tag) && !RAW_TAGS.has(element.tag) && element.children.length === 0
  properties.push({
    key: 'text',
    label: 'Text',
    kind: 'text',
    value: element.text?.content ?? '',
    editable: canEditText,
    reason: canEditText ? null : editableReason
  })
  for (const attr of element.attributes) {
    if (attr.name === 'style') continue
    const editable = element.editable && EDITABLE_ATTRIBUTES.has(attr.name) && !attr.name.startsWith('on')
    properties.push({
      key: `attribute:${attr.name}`,
      label: attr.name,
      kind: 'attribute',
      value: attr.value,
      editable,
      reason: editable ? null : editableReason ?? `${attr.name} is not editable in this subset.`
    })
  }
  const style = attribute(element, 'style')
  const declarations = styleDeclarations(style?.value ?? '')
  for (const declaration of declarations) {
    properties.push({
      key: `style:${declaration.name}`,
      label: declaration.name,
      kind: 'style',
      value: declaration.value,
      editable: element.editable,
      reason: editableReason
    })
  }
  // The inspector offers a small toolbox of supported style properties even when
  // they are absent from the inline style attribute.
  for (const name of ['color', 'background-color', 'font-size', 'font-weight', 'text-align', 'padding', 'margin', 'width', 'height', 'display', 'gap', 'border-radius']) {
    if (declarations.some((declaration) => declaration.name === name)) continue
    properties.push({
      key: `style:${name}`,
      label: name,
      kind: 'style',
      value: '',
      editable: element.editable,
      reason: editableReason
    })
  }
  return properties
}

export interface DesignerComponentModel {
  readonly components: readonly DesignerComponent[]
  readonly rootIds: readonly string[]
  readonly diagnostics: readonly DesignerDiagnostic[]
}

/** Build the component tree shown by the designer (body subtree, or top-level). */
export const componentModel = (model: HtmlDocumentModel): DesignerComponentModel => {
  const components: DesignerComponent[] = []
  const rootIds: string[] = []
  const visibleChildren = (element: HtmlElement): readonly HtmlElement[] =>
    element.children.filter((child) => !RAW_TAGS.has(child.tag))
  const add = (element: HtmlElement, parentId: string | null): void => {
    const children = visibleChildren(element)
    components.push({
      id: element.id,
      tag: element.tag,
      label: elementLabel(element),
      parentId,
      childIds: children.map((child) => child.id),
      text: element.text?.content ?? null,
      attributes: Object.fromEntries(element.attributes.filter((attr) => attr.name !== 'style').map((attr) => [attr.name, attr.value])),
      properties: propertiesFor(element),
      editable: element.editable,
      readOnlyReason: element.readOnlyReason
    })
    for (const child of children) add(child, element.id)
  }
  const container = model.body ?? model.roots[0] ?? null
  if (container !== null) {
    rootIds.push(container.id)
    add(container, null)
  }
  return { components, rootIds, diagnostics: [...model.diagnostics] }
}

interface StyleUpdate {
  readonly name: string
  readonly value: string
}

const applyStyle = (source: string, element: HtmlElement, update: StyleUpdate): string => {
  const style = attribute(element, 'style')
  const declarations = styleDeclarations(style?.value ?? '')
  const index = declarations.findIndex((declaration) => declaration.name === update.name)
  if (index === -1) {
    if (update.value.trim().length > 0) declarations.push({ name: update.name, value: update.value.trim() })
  } else if (update.value.trim().length === 0) {
    declarations.splice(index, 1)
  } else {
    declarations[index] = { name: update.name, value: update.value.trim() }
  }
  const serialized = declarations.map((declaration) => `${declaration.name}: ${declaration.value};`).join(' ')
  if (style !== undefined) {
    return `${source.slice(0, style.nameStart)}style="${escapeAttr(serialized)}"${source.slice(style.valueEnd + (style.quote === null ? 0 : 1))}`
  }
  if (serialized.length === 0) return source
  const insertAt = element.selfClosing ? element.openEnd - 2 : element.openEnd - 1
  return `${source.slice(0, insertAt)} style="${escapeAttr(serialized)}"${source.slice(insertAt)}`
}

export class DesignerEditError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'DesignerEditError'
    this.code = code
  }
}

/** Apply exactly one supported model operation to the original source. */
export const applyDesignerOperation = (
  source: string,
  model: HtmlDocumentModel,
  operation: DesignerOperation
): string => {
  if (model.sourceMode !== 'editable') {
    throw new DesignerEditError('E-DESIGNER-READONLY', 'This document is not well-formed enough for source-safe visual editing.')
  }
  const componentId = operation.kind === 'insert' ? operation.parentId : operation.componentId
  const element = model.byId.get(componentId)
  if (element === undefined) throw new DesignerEditError('E-DESIGNER-COMPONENT', 'That component is no longer present in the document.')
  if (operation.kind === 'text') {
    if (!element.editable || VOID_TAGS.has(element.tag) || RAW_TAGS.has(element.tag) || element.children.length > 0) {
      throw new DesignerEditError('E-DESIGNER-TEXT', 'Text is editable only on a leaf element in this subset.')
    }
    const value = escapeText(operation.value)
    if (element.text !== null) return `${source.slice(0, element.text.start)}${value}${source.slice(element.text.end)}`
    const insertAt = element.closeStart
    return `${source.slice(0, insertAt)}${value}${source.slice(insertAt)}`
  }
  if (operation.kind === 'insert') {
    const parent = model.byId.get(operation.parentId)
    if (parent === undefined) throw new DesignerEditError('E-DESIGNER-COMPONENT', 'The target container is no longer present.')
    if (!parent.editable || VOID_TAGS.has(parent.tag) || RAW_TAGS.has(parent.tag) || parent.selfClosing || parent.closeStart <= parent.openEnd) {
      throw new DesignerEditError('E-DESIGNER-INSERT', 'This element cannot contain an inserted component.')
    }
    const tag = operation.tag.toLowerCase()
    const value = escapeText(operation.text)
    const block = `
<${tag}>${value}</${tag}>`
    return `${source.slice(0, parent.closeStart)}${block}${source.slice(parent.closeStart)}`
  }
  if (operation.kind === 'attribute') {
    const name = operation.name.trim().toLowerCase()
    if (!EDITABLE_ATTRIBUTES.has(name) || name.startsWith('on')) {
      throw new DesignerEditError('E-DESIGNER-ATTRIBUTE', `The ${name} attribute is not editable in this subset.`)
    }
    if (!element.editable) throw new DesignerEditError('E-DESIGNER-READONLY', element.readOnlyReason ?? 'This element is read-only.')
    const existing = attribute(element, name)
    if (existing !== undefined) {
      const replacement = `${existing.name}="${escapeAttr(operation.value)}"`
      return `${source.slice(0, existing.nameStart)}${replacement}${source.slice(existing.valueEnd + (existing.quote === null ? 0 : 1))}`
    }
    const insertAt = element.selfClosing ? element.openEnd - 2 : element.openEnd - 1
    return `${source.slice(0, insertAt)} ${name}="${escapeAttr(operation.value)}"${source.slice(insertAt)}`
  }
  if (!STYLE_PROPERTIES.has(operation.property)) {
    throw new DesignerEditError('E-DESIGNER-STYLE', `The ${operation.property} property is not supported by this designer subset.`)
  }
  if (!element.editable) throw new DesignerEditError('E-DESIGNER-READONLY', element.readOnlyReason ?? 'This element is read-only.')
  return applyStyle(source, element, { name: operation.property, value: operation.value })
}

const safeUrl = (value: string): boolean => !/^\s*(?:javascript|vbscript|data:text\/html)/iu.test(value)

/** Render a script-free preview from the model; never returns the source file. */
export const renderDesignerPreview = (
  model: HtmlDocumentModel,
  options: { baseHref: string; revision: string }
): string => {
  const attributes = (element: HtmlElement): string => {
    const parts: string[] = [` data-sxclaw-id="${escapeAttr(element.id)}"`]
    for (const attr of element.attributes) {
      const name = attr.name.toLowerCase()
      if (name.startsWith('on') || name === 'srcdoc') continue
      if ((name === 'href' || name === 'src') && !safeUrl(attr.value)) continue
      parts.push(` ${name}="${escapeAttr(attr.value)}"`)
    }
    return parts.join('')
  }
  const render = (element: HtmlElement): string => {
    if (PREVIEW_STRIPPED_TAGS.has(element.tag) || element.tag === 'html' || element.tag === 'head') return ''
    if (VOID_TAGS.has(element.tag) || element.selfClosing) return `<${element.tag}${attributes(element)} />`
    if (RAW_TAGS.has(element.tag)) {
      if (element.tag === 'style') {
        // Style text is copied from the source; scripts are never included.
        return `<style>${element.rawContent ?? ''}</style>`
      }
      return ''
    }
    const content = element.parts.map((part) => 'tag' in part ? render(part) : escapeText(part.content)).join('')
    return `<${element.tag}${attributes(element)}>${content}</${element.tag}>`
  }
  const headChildren = model.head === null
    ? ''
    : model.head.parts
      .filter((part) => 'tag' in part && part.tag !== 'script' && part.tag !== 'base' &&
        !(part.tag === 'meta' && attribute(part, 'http-equiv')?.value.toLowerCase() === 'content-security-policy'))
      .map((part) => 'tag' in part ? render(part) : escapeText(part.content))
      .join('')
  const bodyChildren = model.body === null
    ? model.roots.filter((element) => element.tag !== 'html').map(render).join('')
    : model.body.parts.map((part) => 'tag' in part ? render(part) : escapeText(part.content)).join('')
  const bodyAttributes = model.body === null ? '' : attributes(model.body)
  const htmlAttributes = model.roots.find((element) => element.tag === 'html') === undefined
    ? ''
    : attributes(model.roots.find((element) => element.tag === 'html') as HtmlElement)
  const csp = "default-src 'self' data: blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'"
  return `<!doctype html><html data-sxclaw-preview="1"${htmlAttributes}><head><base href="${escapeAttr(options.baseHref)}" /><meta http-equiv="Content-Security-Policy" content="${escapeAttr(csp)}" />${headChildren}</head><body${bodyAttributes}>${bodyChildren}</body><script src="/__sxclaw_designer__/bridge.js"></script></html>`
}

export const DESIGNER_STYLE_KEYS = [...STYLE_PROPERTIES]
