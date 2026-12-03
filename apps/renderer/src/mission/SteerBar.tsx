// Steer Bar (PRD §10.6 / §13.5 steer variant / §10.2 layout). The Composer's compact one-line
// variant, floating 16 px above the Scrubber and centred on the Live Surface. Enter sends guidance
// to the live run (run.steer) — it lands in the Step Track as a "You" note and the agent may replan.
// When the agent asks a question the bar flips to Answer mode: an amber-60% border, the question on
// a single line above, and suggested-answer chips. The right side carries Attach, Pause/Resume, and
// Stop. It focuses after launch; Esc blurs, then a second Esc within 400 ms takes over — but only
// while SXCLAW holds custody. The `@` context field reuses command/IntentField + MentionPicker +
// composerModel wholesale (one Composer, four variants); Increment I positions/mounts it.
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Paperclip, Pause, Play, Square } from 'lucide-react'
import { Core } from '../aperture'
import {
  IntentField,
  MentionPicker,
  activePicker,
  filterCandidates,
  insertMention,
  nextPickerIndex,
  pruneMentions,
  type MentionCandidate,
  type MentionRange,
  type PickerQuery,
} from '../command'
import { getRun, isRunTerminal, runCoreState, runProgress, type Id, type RunStore } from '../runtime'
import {
  answerChips,
  escTakeOver,
  isSteerPaused,
  pauseToggleLabel,
  steerControlsEnabled,
  steerMode,
  steerSendEnabled,
  sxclawHoldsCustody,
} from './steerBarModel'

export interface SteerBarProps {
  store: RunStore
  runId: Id
  /** Candidates for the inline `@` Context picker (parent supplies; the bar filters). */
  contextCandidates?: readonly MentionCandidate[]
  /** Send steer / answer guidance to the live run (run.steer); `context` = attached mention ids. */
  onSteer?: (text: string, context: Id[]) => void
  onPause?: () => void
  onResume?: () => void
  onStop?: () => void
  onTakeOver?: () => void
  /** Notified when the Attach button is pressed (a host may raise a system picker); the bar also
   *  opens its own inline `@` picker so it works standalone. */
  onAttach?: () => void
  /** Focus the field on mount — the Steer Bar receives focus after launch (§10.6). */
  autoFocus?: boolean
  className?: string
}
export function SteerBar(props: SteerBarProps): React.JSX.Element {
  const {
    store, runId, contextCandidates, onSteer, onPause, onResume, onStop, onTakeOver, onAttach,
    autoFocus = true, className,
  } = props

  const run = getRun(store, runId)
  const terminal = run ? isRunTerminal(run) : true
  const custody = run?.custody ?? 'off'
  const question = run?.question
  const mode = steerMode(question !== undefined, terminal)
  const chips = useMemo(() => answerChips(question?.options), [question])
  const paused = run ? isSteerPaused(run.status) : false
  const controls = steerControlsEnabled(terminal)
  const coreState = run ? runCoreState(run) : 'idle'
  const progress = run ? runProgress(store, run) : 0

  // --- Intent field state (mirrors the command Composer; `@` context picker only) ---
  const [value, setValue] = useState('')
  const [mentions, setMentions] = useState<readonly MentionRange[]>([])
  const [picker, setPicker] = useState<PickerQuery | null>(null)
  const [pickerIndex, setPickerIndex] = useState(0)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const caretTargetRef = useRef<number | null>(null)
  const lastEscRef = useRef(0)
  const pickerListId = useId()

  const pickerCandidates = useMemo<MentionCandidate[]>(
    () => (picker && picker.kind === 'context' ? filterCandidates(contextCandidates ?? [], picker.query) : []),
    [picker, contextCandidates],
  )
  const pickerActive = picker !== null && picker.kind === 'context' && pickerCandidates.length > 0
  const pickerOptionId = pickerActive ? `${pickerListId}-opt-${pickerIndex}` : undefined

  // Restore focus + caret after a mention insert / Attach (§9.14).
  useLayoutEffect(() => {
    const target = caretTargetRef.current
    if (target == null) return
    caretTargetRef.current = null
    const ta = taRef.current
    if (ta) {
      ta.focus()
      ta.setSelectionRange(target, target)
    }
  })
  const handleValue = useCallback((next: string, _caret: number): void => {
    setValue(next)
    setMentions((m) => pruneMentions(next, m))
  }, [])

  // The steer bar has no `/` skill picker — keep only `@` context tokens.
  const handlePickerChange = useCallback((q: PickerQuery | null): void => {
    setPicker(q && q.kind === 'context' ? q : null)
    setPickerIndex(0)
  }, [])

  const movePicker = useCallback(
    (delta: number): void => setPickerIndex((i) => nextPickerIndex(i, pickerCandidates.length, delta)),
    [pickerCandidates.length],
  )
  const closePicker = useCallback((): void => setPicker(null), [])

  const commitMention = useCallback(
    (index?: number): void => {
      if (!picker) return
      const candidate = pickerCandidates[index ?? pickerIndex]
      if (!candidate) return
      const label = `@${candidate.label}`
      const tokenEnd = picker.tokenStart + 1 + picker.query.length
      const result = insertMention(value, picker.tokenStart, tokenEnd, {
        type: candidate.type,
        id: candidate.id,
        label,
      })
      setValue(result.text)
      setMentions((m) => [...pruneMentions(result.text, m), result.mention])
      caretTargetRef.current = result.caret
      setPicker(null)
    },
    [picker, pickerCandidates, pickerIndex, value],
  )

  const send = useCallback((): void => {
    if (!steerSendEnabled(value) || terminal) return
    onSteer?.(value, mentions.map((m) => m.id))
    setValue('')
    setMentions([])
    setPicker(null)
  }, [value, terminal, onSteer, mentions])

  // A suggested-answer chip is a one-tap answer sent straight to the run (§10.6 Answer mode).
  const sendChip = useCallback(
    (chip: string): void => {
      if (terminal) return
      onSteer?.(chip, [])
    },
    [terminal, onSteer],
  )
  // Attach: open the inline `@` context picker (append a trigger, focus, restore caret) — and let a
  // host know in case it wants to raise a system picker too (§10.6 Attach / §13.5 "`@` attaches").
  const openAttach = useCallback((): void => {
    onAttach?.()
    const base = value.length > 0 && !value.endsWith(' ') ? `${value} ` : value
    const next = `${base}@`
    setValue(next)
    setMentions((m) => pruneMentions(next, m))
    caretTargetRef.current = next.length
    setPicker(activePicker(next, next.length))
    setPickerIndex(0)
  }, [onAttach, value])

  // Esc: first press blurs; a second within 400 ms takes over — only while SXCLAW holds custody
  // (§10.6). While the picker is open it owns Esc (closes itself), so we ignore it here.
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>): void => {
      if (e.key !== 'Escape' || pickerActive) return
      const now = Date.now()
      if (escTakeOver(now - lastEscRef.current, custody)) {
        e.preventDefault()
        e.stopPropagation()
        lastEscRef.current = 0
        onTakeOver?.()
        return
      }
      lastEscRef.current = now
      taRef.current?.blur()
    },
    [pickerActive, custody, onTakeOver],
  )

  const cls = `ap-steer${className ? ` ${className}` : ''}`
  return (
    <div className={cls} data-mode={mode} onKeyDown={onKeyDown}>
      {mode === 'answer' && question ? (
        <div className="ap-steer-answer">
          <p className="ap-steer-question" title={question.text}>
            <span className="ap-steer-question-k t-caps-xs" aria-hidden="true">SXCLAW asks</span>
            <span className="ap-steer-question-t t-body-s">{question.text}</span>
          </p>
          {chips.length > 0 ? (
            <div className="ap-steer-chips" role="group" aria-label="Suggested answers">
              {chips.map((c, i) => (
                <button
                  key={`${i}-${c}`}
                  type="button"
                  className="ap-steer-chip t-label-s"
                  onClick={() => sendChip(c)}
                  disabled={terminal}
                >
                  {c}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="ap-steer-bar" data-answer={mode === 'answer'}>
        <div className="ap-steer-field">
          <IntentField
            variant="steer"
            value={value}
            mentions={mentions}
            core={<Core state={coreState} size="m" progress={progress} custody={sxclawHoldsCustody(custody)} />}
            textareaRef={taRef}
            autoFocus={autoFocus}
            pickerActive={pickerActive}
            pickerListId={pickerListId}
            {...(pickerOptionId !== undefined ? { pickerActiveOptionId: pickerOptionId } : {})}
            onValueChange={handleValue}
            onLaunch={send}
            onRecall={() => {}}
            onPickerChange={handlePickerChange}
            onPickerNav={movePicker}
            onPickerCommit={() => commitMention()}
            onPickerClose={closePicker}
          />
          {pickerActive && picker ? (
            <MentionPicker
              kind="context"
              candidates={pickerCandidates}
              activeIndex={pickerIndex}
              listId={pickerListId}
              onChoose={(_c, i) => commitMention(i)}
              onHoverIndex={setPickerIndex}
            />
          ) : null}
        </div>

        <div className="ap-steer-actions">
          <button
            type="button"
            className="ap-steer-btn"
            aria-label="Attach context"
            title="Attach context"
            onClick={openAttach}
          >
            <Paperclip size={16} absoluteStrokeWidth />
          </button>
          <button
            type="button"
            className="ap-steer-btn"
            aria-label={pauseToggleLabel(paused)}
            title={pauseToggleLabel(paused)}
            onClick={() => (paused ? onResume?.() : onPause?.())}
            disabled={!controls}
          >
            {paused ? <Play size={16} absoluteStrokeWidth /> : <Pause size={16} absoluteStrokeWidth />}
          </button>
          <button
            type="button"
            className="ap-steer-btn ap-steer-btn--stop"
            aria-label="Stop run"
            title="Stop run"
            onClick={() => onStop?.()}
            disabled={!controls}
          >
            <Square size={15} absoluteStrokeWidth />
          </button>
        </div>
      </div>

    </div>
  )
}

