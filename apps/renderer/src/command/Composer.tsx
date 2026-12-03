// Composer (PRD §13.5, §9.3-9.5, §9.14). The command-variant Composer assembled from its
// sub-components: an IntentField (Core + mention-overlay textarea), a ContextRow (WITH), a
// divider, and a HowRow (mode / agent / model / computer + scope + key hint), with the
// LaunchButton in the intent row's bottom-right and the EstimatePreview 8 px below the
// shell. The visual-state machine (composerVisualState → composerCoreState) drives the Core
// and gating; onModeChange is intercepted here so choosing Autopilot the first time in a
// workspace raises the guard popover (§9.4 item 7) before it commits.
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Core } from '../aperture'
import { IntentField } from './IntentField'
import { ContextRow, type ContextWorkspace } from './ContextRow'
import { HowRow } from './HowRow'
import { LaunchButton } from './LaunchButton'
import { EstimatePreview } from './EstimatePreview'
import { MentionPicker } from './MentionPicker'
import { AUTOPILOT_GUARD_TEXT, needsAutopilotGuard, type Mode } from './modeModel'
import type { Model } from './modelSelectorModel'
import type { Estimate } from './estimateModel'
import {
  composerCoreState,
  composerVisualState,
  defaultHowSettings,
  filterCandidates,
  insertMention,
  launchEnabled,
  nextPickerIndex,
  pruneMentions,
  type AgentProfile,
  type ComposerFlags,
  type ComposerVariant,
  type ComputerAccess,
  type ContextItem,
  type HowSettings,
  type MentionCandidate,
  type MentionRange,
  type PickerQuery,
} from './composerModel'

/** What a launch emits (§13.5 onLaunch). */
export interface ComposerLaunch {
  intent: string
  context: ContextItem[]
  how: HowSettings
  via: 'foreground' | 'background'
}

/** Imperative handle the Command Center drives for §9.12 shortcuts (focus / mode / context). */
export interface CommandComposerHandle {
  /** Focus the intent textarea (Ctrl+N / Ctrl+L). */
  focus(): void
  /** Blur the intent textarea (Escape, when a picker is not open). */
  blur(): void
  /** Set the mode, honouring the Autopilot guard (Alt+1..4). */
  setMode(mode: Mode): void
  /** Raise the Add-context affordance (Ctrl+Shift+A). */
  addContext(): void
  /** Open the Model Selector (Ctrl+M). */
  openModel(): void
  /** Replace the intent text and focus the field — a Quick Start fills the Composer (§9.6). */
  setIntent(value: string): void
}
export interface ComposerProps {
  variant?: ComposerVariant
  workspaceId: string
  /** The workspace chip shown first in the WITH row (tint dot + name, not removable). */
  workspace: ContextWorkspace
  models: Model[]
  agents: AgentProfile[]
  /** Candidates for the inline `@` Context picker (parent supplies; the Composer filters). */
  contextCandidates?: readonly MentionCandidate[]
  /** Candidates for the inline `/` Skill picker. */
  skillCandidates?: readonly MentionCandidate[]
  initialValue?: string
  initialContext?: readonly ContextItem[]
  initialHow?: HowSettings
  /** Runtime-supplied estimate; the parent debounces re-estimation on intent changes. */
  estimate?: Estimate | null
  estimating?: boolean
  blocked?: boolean
  readOnly?: boolean
  launching?: boolean
  launchFailed?: boolean
  launchFailedReason?: string
  mac?: boolean
  compactMode?: boolean
  workspaceDefaultModelId?: string
  disabledReason?: string
  acknowledgedAutopilotWorkspaces?: readonly string[]
  maxVisibleContext?: number
  onLaunch: (launch: ComposerLaunch) => void
  onIntentChange?: (value: string) => void
  onContextChange?: (items: ContextItem[]) => void
  onHowChange?: (how: HowSettings) => void
  onPickerChange?: (picker: PickerQuery | null) => void
  onAddContext?: () => void
  onShowOverflowContext?: () => void
  onDropFiles?: (files: FileList) => void
  recallValue?: () => string | null
  onAcknowledgeAutopilot?: (workspaceId: string) => void
  onRetry?: () => void
  onConnectModel?: () => void
  onOpenAgentPicker?: () => void
  /** Focus of the intent field changed (§9.7 dim: the Command Center dims the rest while typing). */
  onFocusChange?: (focused: boolean) => void
  className?: string
}
export const Composer = forwardRef<CommandComposerHandle, ComposerProps>(function Composer(props, ref): React.JSX.Element {
  const {
    variant = 'command', workspaceId, workspace, models, agents,
    contextCandidates, skillCandidates,
    initialValue = '', initialContext, initialHow,
    estimate = null, estimating = false, blocked = false, readOnly = false,
    launching = false, launchFailed = false, launchFailedReason, mac = false, compactMode = false,
    workspaceDefaultModelId, disabledReason, acknowledgedAutopilotWorkspaces, maxVisibleContext = 0,
    onLaunch, onIntentChange, onContextChange, onHowChange, onPickerChange, onAddContext,
    onShowOverflowContext, onDropFiles, recallValue, onAcknowledgeAutopilot, onRetry, onConnectModel,
    onOpenAgentPicker, onFocusChange, className,
  } = props

  const [value, setValue] = useState(initialValue)
  const [mentions, setMentions] = useState<readonly MentionRange[]>([])
  const [contextItems, setContextItems] = useState<ContextItem[]>(() => [...(initialContext ?? [])])
  const [how, setHow] = useState<HowSettings>(
    () => initialHow ?? defaultHowSettings(models[0]?.id ?? '', agents[0]?.id ?? ''),
  )
  const [focused, setFocused] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [pendingMode, setPendingMode] = useState<Mode | null>(null)
  const [ackLocal, setAckLocal] = useState<ReadonlySet<string>>(() => new Set(acknowledgedAutopilotWorkspaces ?? []))
  const [picker, setPicker] = useState<PickerQuery | null>(null)
  const [pickerIndex, setPickerIndex] = useState(0)
  const [modelOpenSignal, setModelOpenSignal] = useState(0)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const guardRef = useRef<HTMLButtonElement>(null)
  const caretTargetRef = useRef<number | null>(null)
  const pickerListId = useId()

  // The candidates for the open picker, filtered by its query (§9.4).
  const pickerCandidates = useMemo<MentionCandidate[]>(() => {
    if (!picker) return []
    const source = picker.kind === 'context' ? contextCandidates : skillCandidates
    return filterCandidates(source ?? [], picker.query)
  }, [picker, contextCandidates, skillCandidates])
  const pickerActive = picker !== null && pickerCandidates.length > 0
  const pickerOptionId = pickerActive ? `${pickerListId}-opt-${pickerIndex}` : undefined

  // After a mention is inserted, restore focus and place the caret past the token (§9.14).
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

  const flags: ComposerFlags = useMemo(
    () => ({
      focused,
      hasText: value.trim().length > 0,
      estimating,
      hasEstimate: estimate !== null,
      dragOver,
      launching,
      launchFailed,
      blocked,
      readOnly,
    }),
    [focused, value, estimating, estimate, dragOver, launching, launchFailed, blocked, readOnly],
  )
  const visual = composerVisualState(flags)
  const coreState = composerCoreState(visual)
  const enabled = launchEnabled(visual)
  const applyHow = useCallback(
    (next: HowSettings): void => {
      setHow(next)
      onHowChange?.(next)
    },
    [onHowChange],
  )

  const handleValue = useCallback(
    (next: string, _caret: number): void => {
      setValue(next)
      setMentions((m) => pruneMentions(next, m))
      onIntentChange?.(next)
    },
    [onIntentChange],
  )

  // The intent field reports the open `@`/`/` token; we track it and forward to the parent (§9.4).
  const handlePickerChange = useCallback(
    (q: PickerQuery | null): void => {
      setPicker(q)
      setPickerIndex(0)
      onPickerChange?.(q)
    },
    [onPickerChange],
  )

  const movePicker = useCallback(
    (delta: number): void => setPickerIndex((i) => nextPickerIndex(i, pickerCandidates.length, delta)),
    [pickerCandidates.length],
  )

  const closePicker = useCallback((): void => {
    setPicker(null)
    onPickerChange?.(null)
  }, [onPickerChange])

  // Commit the active (or clicked) candidate: swap the token for a sigil-prefixed mention (§9.4/§9.14).
  const commitMention = useCallback(
    (index?: number): void => {
      if (!picker) return
      const candidate = pickerCandidates[index ?? pickerIndex]
      if (!candidate) return
      const trigger = picker.kind === 'context' ? '@' : '/'
      const label = `${trigger}${candidate.label}`
      const tokenEnd = picker.tokenStart + 1 + picker.query.length
      const result = insertMention(value, picker.tokenStart, tokenEnd, {
        type: candidate.type,
        id: candidate.id,
        label,
      })
      setValue(result.text)
      setMentions((m) => [...pruneMentions(result.text, m), result.mention])
      onIntentChange?.(result.text)
      caretTargetRef.current = result.caret
      setPicker(null)
      onPickerChange?.(null)
    },
    [picker, pickerCandidates, pickerIndex, value, onIntentChange, onPickerChange],
  )

  const handleRecall = useCallback((): void => {
    const prev = recallValue?.()
    if (prev != null) {
      setValue(prev)
      onIntentChange?.(prev)
    }
  }, [recallValue, onIntentChange])

  const doLaunch = useCallback(
    (via: 'foreground' | 'background'): void => {
      if (!enabled) return
      onLaunch({ intent: value, context: [...contextItems], how, via })
    },
    [enabled, onLaunch, value, contextItems, how],
  )

  const handleModeChange = useCallback(
    (next: Mode): void => {
      if (needsAutopilotGuard(next, [...ackLocal], workspaceId)) {
        setPendingMode(next)
        return
      }
      applyHow({ ...how, mode: next })
    },
    [ackLocal, workspaceId, applyHow, how],
  )

  const useAutopilot = useCallback((): void => {
    setAckLocal((s) => new Set(s).add(workspaceId))
    onAcknowledgeAutopilot?.(workspaceId)
    applyHow({ ...how, mode: 'autopilot' })
    setPendingMode(null)
  }, [workspaceId, onAcknowledgeAutopilot, applyHow, how])

  const removeContext = useCallback(
    (id: string): void => {
      setContextItems((items) => {
        const next = items.filter((i) => i.id !== id)
        onContextChange?.(next)
        return next
      })
    },
    [onContextChange],
  )

  const onDrop = useCallback(
    (e: React.DragEvent): void => {
      e.preventDefault()
      setDragOver(false)
      if (e.dataTransfer?.files?.length) onDropFiles?.(e.dataTransfer.files)
    },
    [onDropFiles],
  )

  const handleFocusChange = useCallback(
    (f: boolean): void => {
      setFocused(f)
      onFocusChange?.(f)
    },
    [onFocusChange],
  )

  // The Command Center drives focus / mode / context from window-level shortcuts (§9.12).
  useImperativeHandle(
    ref,
    (): CommandComposerHandle => ({
      focus: () => taRef.current?.focus(),
      blur: () => taRef.current?.blur(),
      setMode: (mode) => handleModeChange(mode),
      addContext: () => onAddContext?.(),
      openModel: () => setModelOpenSignal((n) => n + 1),
      setIntent: (v) => {
        setValue(v)
        setMentions((m) => pruneMentions(v, m))
        onIntentChange?.(v)
        caretTargetRef.current = v.length // focus + caret-to-end via the layout effect
      },
    }),
    [handleModeChange, onAddContext, onIntentChange],
  )

  // Move focus to the guard's confirm button when it appears (§9.4 item 7).
  useEffect(() => {
    if (pendingMode === 'autopilot') guardRef.current?.focus()
  }, [pendingMode])

  const roPlaceholder = readOnly ? (disabledReason ?? 'This workspace is read-only') : undefined
  const showEstimate = estimate !== null && !estimating && !launching && !blocked

  return (
    <div className={`ap-composer ap-composer--${variant}${className ? ` ${className}` : ''}`}>
      <div
        className="ap-composer-shell"
        data-state={visual}
        data-focused={focused}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        <span className="ap-composer-edge" aria-hidden="true" />

        <div className="ap-row ap-row--intent">
          <IntentField
            variant={variant}
            value={value}
            mentions={mentions}
            core={<Core state={coreState} size="l" />}
            textareaRef={taRef}
            readOnly={readOnly}
            autoFocus={variant === 'command'}
            pickerActive={pickerActive}
            pickerListId={pickerListId}
            {...(pickerOptionId !== undefined ? { pickerActiveOptionId: pickerOptionId } : {})}
            onValueChange={handleValue}
            onLaunch={doLaunch}
            onRecall={handleRecall}
            onPickerChange={handlePickerChange}
            onPickerNav={movePicker}
            onPickerCommit={() => commitMention()}
            onPickerClose={closePicker}
            onFocusChange={handleFocusChange}
            {...(roPlaceholder !== undefined ? { placeholder: roPlaceholder } : {})}
          />
          <LaunchButton enabled={enabled} launching={launching} onLaunch={() => doLaunch('foreground')} />
          {pickerActive && picker ? (
            <MentionPicker
              kind={picker.kind}
              candidates={pickerCandidates}
              activeIndex={pickerIndex}
              listId={pickerListId}
              onChoose={(_c, i) => commitMention(i)}
              onHoverIndex={setPickerIndex}
            />
          ) : null}
          {dragOver ? (
            <div className="ap-composer-dropzone" aria-hidden="true">
              <span>Drop to add as context</span>
            </div>
          ) : null}
        </div>

        <div className="ap-row ap-row--with">
          <span className="ap-row-label" aria-hidden="true">
            WITH
          </span>
          <ContextRow
            workspace={workspace}
            items={contextItems}
            maxVisible={maxVisibleContext}
            readOnly={readOnly}
            onRemove={removeContext}
            onAddContext={() => onAddContext?.()}
            onShowOverflow={() => onShowOverflowContext?.()}
          />
        </div>

        <div className="ap-composer-divider" aria-hidden="true" />

        <div className="ap-row ap-row--how">
          <span className="ap-row-label" aria-hidden="true">
            HOW
          </span>
          <HowRow
            how={how}
            models={models}
            agents={agents}
            estimate={estimate}
            estimating={estimating}
            mac={mac}
            readOnly={readOnly}
            compactMode={compactMode}
            modelOpenSignal={modelOpenSignal}
            onModeChange={handleModeChange}
            onModelChange={(id) => applyHow({ ...how, modelId: id })}
            onComputerAccessChange={(access: ComputerAccess) => applyHow({ ...how, computerAccess: access })}
            onOpenAgentPicker={() => onOpenAgentPicker?.()}
            {...(workspaceDefaultModelId !== undefined ? { workspaceDefaultModelId } : {})}
          />
        </div>
      </div>

      {blocked ? (
        <div className="ap-composer-status is-blocked" role="status">
          <span>No model is connected. Connect one or use the on-device model.</span>
          <button type="button" className="ap-composer-status-action" onClick={() => onConnectModel?.()}>
            Connect a model
          </button>
        </div>
      ) : null}

      {launchFailed ? (
        <div className="ap-composer-status is-error" role="alert">
          <span>{launchFailedReason ?? 'Launch failed.'}</span>
          <button type="button" className="ap-composer-status-action" onClick={() => onRetry?.()}>
            Retry
          </button>
        </div>
      ) : null}

      {showEstimate ? <EstimatePreview estimate={estimate} /> : null}

      {pendingMode === 'autopilot' ? (
        <div
          className="ap-composer-guard"
          role="dialog"
          aria-label="Enable Autopilot"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setPendingMode(null)
          }}
        >
          <p className="ap-composer-guard-text">{AUTOPILOT_GUARD_TEXT}</p>
          <div className="ap-composer-guard-actions">
            <button type="button" className="ap-composer-guard-keep" onClick={() => setPendingMode(null)}>
              Keep Act
            </button>
            <button ref={guardRef} type="button" className="ap-composer-guard-use" onClick={useAutopilot}>
              Use Autopilot
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
})
/* @APPEND-COMPOSER-COMP-2 */
