// IntentField (PRD §9.3 intent row, §9.14 mention overlay, §13.5). The Composer's first
// row: a Core (size l) in a 48 px slot, then a textarea whose text well starts 68 px from
// the left. A transparent textarea keeps native IME, spellcheck, and undo while an overlay
// layer paints the same text with mention tokens as chips (§9.14). The row auto-grows
// 56→210 px. Enter routes through launchIntent (foreground / background / native newline),
// Up in an empty field recalls the last intent, and `@` / `/` open the inline pickers via
// activePicker — the parent owns the picker UI and mention insertion.
import { useCallback, useLayoutEffect, useRef } from 'react'
import {
  activePicker,
  intentPlaceholder,
  launchIntent,
  shouldRecall,
  type ComposerVariant,
  type MentionRange,
  type PickerQuery,
} from './composerModel'

const TEXTAREA_MAX = 178 // px; keeps the intent row within its 210 px cap (§9.3)

export interface IntentFieldProps {
  variant: ComposerVariant
  value: string
  mentions: readonly MentionRange[]
  /** The Core element for the 48 px slot; the parent supplies it with the right state. */
  core: React.ReactNode
  onValueChange: (value: string, caret: number) => void
  onLaunch: (intent: 'foreground' | 'background') => void
  onRecall: () => void
  onPickerChange: (picker: PickerQuery | null) => void
  onFocusChange?: (focused: boolean) => void
  /** When a picker is open the parent handles Up/Down (nav), Enter/Tab (commit), Esc (close). */
  pickerActive?: boolean
  pickerListId?: string
  pickerActiveOptionId?: string
  onPickerNav?: (delta: number) => void
  onPickerCommit?: () => void
  onPickerClose?: () => void
  placeholder?: string
  readOnly?: boolean
  autoFocus?: boolean
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>
  className?: string
}

interface Segment {
  text: string
  mention: MentionRange | null
}
// Split the text into plain / mention segments for the overlay paint layer (§9.14).
function overlaySegments(text: string, mentions: readonly MentionRange[]): Segment[] {
  const valid = mentions
    .filter((m) => text.slice(m.start, m.end) === m.label)
    .slice()
    .sort((a, b) => a.start - b.start)
  const out: Segment[] = []
  let i = 0
  for (const m of valid) {
    if (m.start < i) continue // skip overlapping ranges
    if (m.start > i) out.push({ text: text.slice(i, m.start), mention: null })
    out.push({ text: text.slice(m.start, m.end), mention: m })
    i = m.end
  }
  if (i < text.length) out.push({ text: text.slice(i), mention: null })
  return out
}

export function IntentField(props: IntentFieldProps): React.JSX.Element {
  const {
    variant, value, mentions, core, onValueChange, onLaunch, onRecall, onPickerChange,
    onFocusChange, pickerActive = false, pickerListId, pickerActiveOptionId, onPickerNav,
    onPickerCommit, onPickerClose, placeholder, readOnly = false, autoFocus = false,
    textareaRef, className,
  } = props
  const localRef = useRef<HTMLTextAreaElement>(null)
  const taRef = textareaRef ?? localRef
  const overlayRef = useRef<HTMLDivElement>(null)

  // Auto-grow the textarea (56→210 px row) after every value change.
  useLayoutEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = `${Math.min(ta.scrollHeight, TEXTAREA_MAX)}px`
  }, [value, taRef])

  const syncScroll = useCallback((): void => {
    const ta = taRef.current
    const ov = overlayRef.current
    if (ta && ov) ov.scrollTop = ta.scrollTop
  }, [taRef])

  const emitPicker = useCallback(
    (text: string, caret: number): void => onPickerChange(activePicker(text, caret)),
    [onPickerChange],
  )
  const onChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>): void => {
      const caret = e.target.selectionStart ?? e.target.value.length
      onValueChange(e.target.value, caret)
      emitPicker(e.target.value, caret)
    },
    [onValueChange, emitPicker],
  )

  const onSelect = useCallback(
    (e: React.SyntheticEvent<HTMLTextAreaElement>): void => {
      const ta = e.currentTarget
      emitPicker(ta.value, ta.selectionStart ?? ta.value.length)
    },
    [emitPicker],
  )

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
      if (pickerActive) {
        // Picker owns these keys while open; stopPropagation keeps the window-level
        // Command Center shortcuts (§9.12) from double-acting on them.
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          e.stopPropagation()
          onPickerNav?.(1)
          return
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault()
          e.stopPropagation()
          onPickerNav?.(-1)
          return
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault()
          e.stopPropagation()
          onPickerCommit?.()
          return
        }
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onPickerClose?.()
          return
        }
      }
      const intent = launchIntent(e)
      if (intent === 'foreground' || intent === 'background') {
        e.preventDefault()
        onLaunch(intent)
        return
      }
      if (intent === 'newline') return // let the textarea insert the newline natively
      if (shouldRecall(e, value.length > 0)) {
        e.preventDefault()
        onRecall()
      }
    },
    [pickerActive, onPickerNav, onPickerCommit, onPickerClose, value, onLaunch, onRecall],
  )

  const segments = overlaySegments(value, mentions)
  const ph = placeholder ?? intentPlaceholder(variant)

  return (
    <div className={`ap-intent${className ? ` ${className}` : ''}`}>
      <div className="ap-intent-core" aria-hidden="true">
        {core}
      </div>
      <div className="ap-intent-well">
        <div ref={overlayRef} className="ap-intent-overlay" aria-hidden="true">
          {segments.map((s, idx) =>
            s.mention ? (
              <span key={idx} className="ap-mention" data-mention-type={s.mention.type}>
                {s.text}
              </span>
            ) : (
              <span key={idx}>{s.text}</span>
            ),
          )}
          {'​'}
        </div>
        <textarea
          ref={taRef}
          className="ap-intent-textarea"
          value={value}
          rows={1}
          placeholder={ph}
          readOnly={readOnly}
          spellCheck
          autoFocus={autoFocus}
          aria-label={ph}
          role={pickerActive ? 'combobox' : undefined}
          aria-expanded={pickerActive ? true : undefined}
          aria-autocomplete={pickerActive ? 'list' : undefined}
          aria-controls={pickerActive ? pickerListId : undefined}
          aria-activedescendant={pickerActive ? pickerActiveOptionId : undefined}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onSelect={onSelect}
          onScroll={syncScroll}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
        />
      </div>
    </div>
  )
}
/* @APPEND-INTENT-2 */
