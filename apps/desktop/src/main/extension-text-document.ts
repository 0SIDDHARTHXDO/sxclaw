import type { ExtensionDocumentSnapshot } from '@openassist/shared-contracts'
import { Position, Range, EndOfLine } from './extension-text-types'
const updaters = new WeakMap<object, (snapshot: ExtensionDocumentSnapshot | null) => void>()
export const updateExtensionTextDocument = (document: object, snapshot: ExtensionDocumentSnapshot | null): void => { updaters.get(document)?.(snapshot) }

/** Read-only document captured at an explicit openTextDocument request. */
export class ExtensionTextDocument<TUri extends { fsPath: string }> {
  readonly uri: TUri
  readonly fileName: string
  #snapshot: ExtensionDocumentSnapshot
  get languageId(): string { return this.#snapshot.languageId }
  get version(): number { return this.#snapshot.version }
  get isDirty(): boolean { return this.#snapshot.isDirty }
  readonly isUntitled = false
  #closed = false
  get isClosed(): boolean { return this.#closed }
  get eol(): number { return this.#text.includes('\r\n') ? EndOfLine.CRLF : EndOfLine.LF }
  #text: string
  #lines: string[]
  #starts: number[] = [0]
  readonly #save: (() => Promise<boolean>) | undefined
  constructor(uri: TUri, snapshot: ExtensionDocumentSnapshot, save?: () => Promise<boolean>) {
    this.#save = save
    this.uri = uri
    this.fileName = uri.fsPath
    this.#snapshot = snapshot
    this.#text = snapshot.text
    this.#lines = snapshot.text.split(/\r\n|\r|\n/u)
    const breaks = /\r\n|\r|\n/gu
    for (const match of snapshot.text.matchAll(breaks)) this.#starts.push(match.index + match[0].length)
    updaters.set(this, value => {
      if (value === null) { this.#closed = true; return }
      if (this.#closed || value.version < this.#snapshot.version) return
      this.#snapshot = value
      this.#text = value.text
      this.#lines = value.text.split(/\r\n|\r|\n/u)
      this.#starts = [0]
      for (const match of value.text.matchAll(/\r\n|\r|\n/gu)) this.#starts.push(match.index + match[0].length)
    })
    Object.freeze(this)
  }
  get lineCount(): number { return this.#lines.length }
  validatePosition(position: Position): Position {
    const line = Math.min(position.line, this.lineCount - 1)
    return new Position(line, position.line >= this.lineCount ? this.#lines[line]!.length : Math.min(position.character, this.#lines[line]!.length))
  }
  validateRange(range: Range): Range { return new Range(this.validatePosition(range.start), this.validatePosition(range.end)) }
  offsetAt(position: Position): number {
    const value = this.validatePosition(position)
    return this.#starts[value.line]! + value.character
  }
  positionAt(offset: number): Position {
    const value = Math.max(0, Math.min(this.#text.length, Math.floor(Number.isFinite(offset) ? offset : 0)))
    let low = 0
    let high = this.#starts.length
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2)
      if (this.#starts[mid]! <= value) low = mid
      else high = mid
    }
    return new Position(low, Math.min(value - this.#starts[low]!, this.#lines[low]!.length))
  }
  getText(range?: Range): string {
    return range === undefined ? this.#text : this.#text.slice(this.offsetAt(range.start), this.offsetAt(range.end))
  }
  lineAt(value: number | Position) {
    const line = typeof value === 'number' ? value : value.line
    if (!Number.isInteger(line) || line < 0 || line >= this.lineCount) throw new RangeError('Line is outside the document.')
    const text = this.#lines[line]!
    const range = new Range(line, 0, line, text.length)
    return Object.freeze({ lineNumber: line, text, range,
      rangeIncludingLineBreak: line + 1 < this.lineCount ? new Range(line, 0, line + 1, 0) : range,
      firstNonWhitespaceCharacterIndex: text.search(/\S/u) === -1 ? text.length : text.search(/\S/u),
      isEmptyOrWhitespace: !/\S/u.test(text) })
  }
  async save(): Promise<boolean> {
    if (this.#save === undefined) throw new Error('TextDocument.save is unavailable for this read-only snapshot.')
    return this.#save()
  }
}
