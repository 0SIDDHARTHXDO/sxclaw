/** UTF-16 editor coordinates exposed by the supported extension API. No file I/O. */
export class Position {
  readonly line: number
  readonly character: number

  constructor(line: number, character: number) {
    if (!Number.isSafeInteger(line) || line < 0 || !Number.isSafeInteger(character) || character < 0) {
      throw new RangeError('Position coordinates must be non-negative integers.')
    }
    this.line = line
    this.character = character
    Object.freeze(this)
  }

  compareTo(other: Position): number {
    return this.line === other.line ? Math.sign(this.character - other.character) : Math.sign(this.line - other.line)
  }
  isBefore(other: Position): boolean { return this.compareTo(other) < 0 }
  isBeforeOrEqual(other: Position): boolean { return this.compareTo(other) <= 0 }
  isAfter(other: Position): boolean { return this.compareTo(other) > 0 }
  isAfterOrEqual(other: Position): boolean { return this.compareTo(other) >= 0 }
  isEqual(other: Position): boolean { return this.compareTo(other) === 0 }

  translate(lineDelta?: number, characterDelta?: number): Position
  translate(change: { lineDelta?: number; characterDelta?: number }): Position
  translate(change: number | { lineDelta?: number; characterDelta?: number } = 0, characterDelta = 0): Position {
    const line = typeof change === 'number' ? change : change.lineDelta ?? 0
    const character = typeof change === 'number' ? characterDelta : change.characterDelta ?? 0
    return this.with(this.line + line, this.character + character)
  }

  with(line?: number, character?: number): Position
  with(change: { line?: number; character?: number }): Position
  with(change: number | { line?: number; character?: number } = this.line, character = this.character): Position {
    const line = typeof change === 'number' ? change : change.line ?? this.line
    const column = typeof change === 'number' ? character : change.character ?? this.character
    return line === this.line && column === this.character ? this : new Position(line, column)
  }
}

export class Range {
  readonly start: Position
  readonly end: Position

  constructor(start: Position, end: Position)
  constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number)
  constructor(start: Position | number, end: Position | number, endLine?: number, endCharacter?: number) {
    const first = typeof start === 'number' ? new Position(start, end as number) : start
    const last = typeof start === 'number' ? new Position(endLine!, endCharacter!) : end as Position
    if (!(first instanceof Position) || !(last instanceof Position)) throw new TypeError('Range needs two Positions.')
    this.start = first.isBeforeOrEqual(last) ? first : last
    this.end = first.isBeforeOrEqual(last) ? last : first
    // Selection adds its direction before freezing itself.
    if (new.target === Range) Object.freeze(this)
  }

  get isEmpty(): boolean { return this.start.isEqual(this.end) }
  get isSingleLine(): boolean { return this.start.line === this.end.line }
  contains(value: Position | Range): boolean {
    if (value instanceof Range) return this.contains(value.start) && this.contains(value.end)
    return this.start.isBeforeOrEqual(value) && this.end.isAfterOrEqual(value)
  }
  isEqual(other: Range): boolean { return this.start.isEqual(other.start) && this.end.isEqual(other.end) }
  intersection(other: Range): Range | undefined {
    const start = this.start.isAfter(other.start) ? this.start : other.start
    const end = this.end.isBefore(other.end) ? this.end : other.end
    return start.isAfter(end) ? undefined : new Range(start, end)
  }
  union(other: Range): Range {
    return new Range(this.start.isBefore(other.start) ? this.start : other.start, this.end.isAfter(other.end) ? this.end : other.end)
  }

  with(start?: Position, end?: Position): Range
  with(change: { start?: Position; end?: Position }): Range
  with(change: Position | { start?: Position; end?: Position } = this.start, end = this.end): Range {
    const start = change instanceof Position ? change : change.start ?? this.start
    const last = change instanceof Position ? end : change.end ?? this.end
    return start.isEqual(this.start) && last.isEqual(this.end) ? this : new Range(start, last)
  }
}

export class Selection extends Range {
  readonly anchor: Position
  readonly active: Position
  constructor(anchor: Position, active: Position)
  constructor(anchorLine: number, anchorCharacter: number, activeLine: number, activeCharacter: number)
  constructor(anchor: Position | number, active: Position | number, activeLine?: number, activeCharacter?: number) {
    const first = typeof anchor === 'number' ? new Position(anchor, active as number) : anchor
    const last = typeof anchor === 'number' ? new Position(activeLine!, activeCharacter!) : active as Position
    super(first, last)
    this.anchor = first
    this.active = last
    Object.freeze(this)
  }
  get isReversed(): boolean { return this.anchor.isAfter(this.active) }
}

export const EndOfLine = Object.freeze({ LF: 1, CRLF: 2 } as const)

export class TextEdit {
  range: Range
  newText: string
  newEol?: number
  constructor(range: Range, newText: string) {
    if (!(range instanceof Range) || typeof newText !== 'string') throw new TypeError('TextEdit needs a Range and text.')
    this.range = range
    this.newText = newText
  }
  static replace(range: Range, newText: string): TextEdit { return new TextEdit(range, newText) }
  static insert(position: Position, newText: string): TextEdit { return new TextEdit(new Range(position, position), newText) }
  static delete(range: Range): TextEdit { return new TextEdit(range, '') }
  static setEndOfLine(eol: number): TextEdit {
    if (eol !== EndOfLine.LF && eol !== EndOfLine.CRLF) throw new RangeError('Unknown end-of-line sequence.')
    const edit = new TextEdit(new Range(0, 0, 0, 0), '')
    edit.newEol = eol
    return edit
  }
}
