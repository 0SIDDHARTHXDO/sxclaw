import { NativeSelect } from "../primitives/Select"
/**
 * CodeSettingsPanel — the CODE section's settings overlay (PRDIDE §6.12,
 * FR-CODE-066…070).
 *
 * It edits a LOCAL DRAFT and persists changed groups through the code-settings
 * store on a short debounce; the store applies them live (single source of
 * truth), so the editor, terminal, git panel, and agent all react without any
 * main→renderer broadcast. Whole groups are sent per the contract's patch
 * semantics — no deep-merge on the nested autoVerify object.
 *
 * push --force is fixed off in v1 (FR-CODE-069): the toggle renders read-only
 * and disabled, never a control that could enable it.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type {
  CodeAiSettings,
  CodeChatModel,
  CodeEditorSettings,
  CodeGitSettings,
  CodePermissionLevel,
  CodeTaskSettings,
  CodeTerminalSettings,
  CodeTermShell
} from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { useDialogFocus } from '../useDialogFocus'
import { codeSettingsErrorToSx } from './codeErrorModel'
import { useCodeSettings } from './code-settings-store'

type LocalizedText = Record<keyof typeof en, string>
type Tab = 'editor' | 'ai' | 'terminal' | 'git' | 'tasks'

/** The runner's hard per-turn ceiling (MAX_ALLOWED_ITERATIONS). A higher setting is clamped to it in main. */
const AGENT_STEP_CEILING = 16

const PERMISSION_LEVELS: readonly CodePermissionLevel[] = ['read-only', 'propose', 'edit', 'execute']

const clampNumber = (raw: string, min: number, max: number, fallback: number): number => {
  const value = Number.parseFloat(raw)
  if (Number.isNaN(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

export function CodeSettingsPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const settings = useCodeSettings((state) => state.settings)
  const saving = useCodeSettings((state) => state.saving)
  const error = useCodeSettings((state) => state.error)
  const closePanel = useCodeSettings((state) => state.closePanel)
  const update = useCodeSettings((state) => state.update)
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(
    () => (error === null ? null : codeSettingsErrorToSx(error, text)),
    [error, text]
  )

  const [tab, setTab] = useState<Tab>('editor')
  const [draft, setDraft] = useState(settings)
  const [models, setModels] = useState<readonly CodeChatModel[]>([])
  const [shells, setShells] = useState<readonly CodeTermShell[]>([])
  const draftRef = useRef(draft)
  draftRef.current = draft
  const persistedRef = useRef(settings)
  persistedRef.current = settings
  // Real modal focus: focus enters the panel (the active tab, via
  // data-autofocus), Tab is trapped inside, Escape closes, and focus is
  // restored to the trigger on close. This hook owns Escape — no separate
  // window listener below.
  const panelRef = useRef<HTMLDivElement>(null)
  useDialogFocus(true, closePanel, panelRef)

  // Load the model list (default coding model, FR-CODE-067) and shells
  // (default shell, FR-CODE-068) once when the panel opens. Failures are
  // non-fatal: the selects just fall back to their "use default" option.
  useEffect(() => {
    let cancelled = false
    void window.desktopApi.codechat.listModels().then((result) => {
      if (!cancelled && result.ok) setModels(result.data.models)
    })
    void window.desktopApi.codeterm.getState().then((result) => {
      if (!cancelled && result.ok) setShells(result.data.shells)
    })
    return () => { cancelled = true }
  }, [])

  // Persist the changed groups on a short debounce so a slider drag or a typed
  // font name is one write, not one per keystroke. Only groups that actually
  // differ from the persisted copy are sent (whole-group patch semantics).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = persistedRef.current
      const patch: Parameters<typeof update>[0] = {}
      if (JSON.stringify(draft.editor) !== JSON.stringify(current.editor)) patch.editor = draft.editor
      if (JSON.stringify(draft.ai) !== JSON.stringify(current.ai)) patch.ai = draft.ai
      if (JSON.stringify(draft.terminal) !== JSON.stringify(current.terminal)) patch.terminal = draft.terminal
      if (JSON.stringify(draft.git) !== JSON.stringify(current.git)) patch.git = draft.git
      if (Object.keys(patch).length > 0) void update(patch)
    }, 450)
    return () => window.clearTimeout(timer)
  }, [draft, update])

  // If the store's persisted settings change from elsewhere while the draft is
  // in sync, adopt them; never clobber edits the user is mid-way through.
  useEffect(() => {
    if (JSON.stringify(draftRef.current) === JSON.stringify(settings)) return
    // Only re-sync when the draft has no pending divergence from what we last
    // persisted — otherwise the debounce above still owns the draft.
    if (JSON.stringify(draftRef.current) === JSON.stringify(persistedRef.current)) setDraft(settings)
  }, [settings])

  const setEditor = (partial: Partial<CodeEditorSettings>): void =>
    setDraft((previous) => ({ ...previous, editor: { ...previous.editor, ...partial } }))
  const setAi = (partial: Partial<CodeAiSettings>): void =>
    setDraft((previous) => ({ ...previous, ai: { ...previous.ai, ...partial } }))
  const setAutoVerify = (partial: Partial<CodeAiSettings['autoVerify']>): void =>
    setDraft((previous) => ({ ...previous, ai: { ...previous.ai, autoVerify: { ...previous.ai.autoVerify, ...partial } } }))
  const setTerminal = (partial: Partial<CodeTerminalSettings>): void =>
    setDraft((previous) => ({ ...previous, terminal: { ...previous.terminal, ...partial } }))
  const setGit = (partial: Partial<CodeGitSettings>): void =>
    setDraft((previous) => ({ ...previous, git: { ...previous.git, ...partial } }))
  const setTasks = (partial: Partial<CodeTaskSettings>): void =>
    setDraft((previous) => ({ ...previous, tasks: { ...previous.tasks, ...partial } }))

  const permissionLabel = (level: CodePermissionLevel): string =>
    level === 'read-only' ? text.codeAgentPermReadOnly
      : level === 'propose' ? text.codeAgentPermPropose
        : level === 'edit' ? text.codeAgentPermEdit
          : text.codeAgentPermExecute

  const tabs: readonly { id: Tab; label: string }[] = [
    { id: 'editor', label: text.codeSettingsTabEditor },
    { id: 'ai', label: text.codeSettingsTabAI },
    { id: 'terminal', label: text.codeSettingsTabTerminal },
    { id: 'git', label: text.codeSettingsTabGit },
    { id: 'tasks', label: text.codeSettingsTabTasks }
  ]

  return (
    <div className="code-dialog-overlay code-settings-overlay" role="presentation" onClick={closePanel}>
      <div
        className="code-settings-panel"
        role="dialog"
        aria-modal="true"
        aria-label={text.codeSettingsTitle}
        ref={panelRef}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="code-settings-header">
          <div>
            <h2 className="code-settings-title">{text.codeSettingsTitle}</h2>
            <p className="code-settings-subtitle">{text.codeSettingsSubtitle}</p>
          </div>
          <div className="code-settings-header-right">
            <span className="code-settings-save-state" aria-live="polite">
              {saving ? text.codeSettingsSaving : ''}
            </span>
            <button className="code-icon-button" onClick={closePanel} aria-label={text.codeSettingsClose} title={text.codeSettingsClose}>
              <X size={16} />
            </button>
          </div>
        </header>
        {errorRecord !== null && (
          <ErrorAnatomy
            key={`${errorRecord.what}\u0000${errorRecord.why}`}
            className="code-settings-error"
            error={errorRecord}
            chrome={errorChrome}
            onDismiss={() => useCodeSettings.getState().dismissError()}
          />
        )}
        <nav className="code-settings-tabs" role="tablist" aria-label={text.codeSettingsTitle}>
          {tabs.map((entry) => (
            <button
              key={entry.id}
              role="tab"
              type="button"
              aria-selected={tab === entry.id}
              className="code-settings-tab"
              data-active={tab === entry.id}
              data-autofocus={tab === entry.id ? true : undefined}
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </nav>
        <div className="code-settings-body" role="tabpanel">
          {tab === 'editor' && renderEditor()}
          {tab === 'ai' && renderAi()}
          {tab === 'terminal' && renderTerminal()}
          {tab === 'git' && renderGit()}
          {tab === 'tasks' && renderTasks()}
        </div>
      </div>
    </div>
  )

  // The tab bodies are declared as hoisted functions so the JSX above can call
  // them while they still close over `draft` and the setters. Keeping them out
  // of the return keeps that block readable.
  function renderEditor(): React.JSX.Element {
    const editor = draft.editor
    return (
      <div className="code-settings-group">
        <label className="code-settings-row code-settings-row-stack">
          <span className="code-settings-label">{text.codeSettingsFontFamily}</span>
          <input
            className="code-settings-input"
            type="text"
            value={editor.fontFamily}
            onChange={(event) => setEditor({ fontFamily: event.target.value })}
          />
          <span className="code-settings-hint">{text.codeSettingsFontFamilyHint}</span>
        </label>
        <label className="code-settings-row">
          <span className="code-settings-label">{text.codeSettingsFontSize}</span>
          <input
            className="code-settings-input code-settings-input-num"
            type="number"
            min={8}
            max={32}
            value={editor.fontSize}
            onChange={(event) => setEditor({ fontSize: Math.round(clampNumber(event.target.value, 8, 32, editor.fontSize)) })}
          />
        </label>
        <label className="code-settings-row">
          <span className="code-settings-label">{text.codeSettingsTabSize}</span>
          <input
            className="code-settings-input code-settings-input-num"
            type="number"
            min={1}
            max={8}
            value={editor.tabSize}
            onChange={(event) => setEditor({ tabSize: Math.round(clampNumber(event.target.value, 1, 8, editor.tabSize)) })}
          />
        </label>
        <label className="code-settings-row">
          <span className="code-settings-label">{text.codeSettingsCursorStyle}</span>
          <NativeSelect
            className="code-settings-input"
            value={editor.cursorStyle}
            onChange={(event) => setEditor({ cursorStyle: event.target.value as CodeEditorSettings['cursorStyle'] })}
          >
            <option value="line">{text.codeSettingsCursorLine}</option>
            <option value="block">{text.codeSettingsCursorBlock}</option>
            <option value="underline">{text.codeSettingsCursorUnderline}</option>
          </NativeSelect>
        </label>
        <label className="code-settings-row">
          <span className="code-settings-label">{text.codeSettingsAutoSave}</span>
          <NativeSelect
            className="code-settings-input"
            value={editor.autoSave}
            onChange={(event) => setEditor({ autoSave: event.target.value as CodeEditorSettings['autoSave'] })}
          >
            <option value="off">{text.codeSettingsAutoSaveOff}</option>
            <option value="afterDelay">{text.codeSettingsAutoSaveDelay}</option>
            <option value="onFocusChange">{text.codeSettingsAutoSaveFocus}</option>
          </NativeSelect>
        </label>
        <label className="code-settings-row code-settings-row-toggle">
          <input type="checkbox" checked={editor.insertSpaces} onChange={(event) => setEditor({ insertSpaces: event.target.checked })} />
          <span className="code-settings-label">{text.codeSettingsInsertSpaces}</span>
        </label>
        <label className="code-settings-row code-settings-row-toggle">
          <input type="checkbox" checked={editor.wordWrap} onChange={(event) => setEditor({ wordWrap: event.target.checked })} />
          <span className="code-settings-label">{text.codeSettingsWordWrap}</span>
        </label>
        <label className="code-settings-row code-settings-row-toggle">
          <input type="checkbox" checked={editor.minimap} onChange={(event) => setEditor({ minimap: event.target.checked })} />
          <span className="code-settings-label">{text.codeSettingsMinimap}</span>
        </label>
        <label className="code-settings-row code-settings-row-toggle">
          <input type="checkbox" checked={editor.lineNumbers} onChange={(event) => setEditor({ lineNumbers: event.target.checked })} />
          <span className="code-settings-label">{text.codeSettingsLineNumbers}</span>
        </label>
      </div>
    )
  }

  function renderAi(): React.JSX.Element {
    const ai = draft.ai
    return (
      <div className="code-settings-group">
        <label className="code-settings-row code-settings-row-stack">
          <span className="code-settings-label">{text.codeSettingsDefaultModel}</span>
          <NativeSelect
            className="code-settings-input"
            searchable value={ai.defaultModelRef ?? ''}
            onChange={(event) => setAi({ defaultModelRef: event.target.value === '' ? null : event.target.value })}
          >
            <option value="">{text.codeSettingsUseDockModel}</option>
            {models.map((model) => (
              <option key={model.ref} value={model.ref} data-search-only={model.visibleByDefault === false}>{model.providerLabel} — {model.modelId}</option>
            ))}
          </NativeSelect>
        </label>
        <label className="code-settings-row code-settings-row-stack">
          <span className="code-settings-label">{text.codeSettingsPermissionLevel}</span>
          <NativeSelect
            className="code-settings-input"
            value={ai.defaultPermissionLevel}
            onChange={(event) => setAi({ defaultPermissionLevel: event.target.value as CodePermissionLevel })}
          >
            {PERMISSION_LEVELS.map((level) => (
              <option key={level} value={level}>{permissionLabel(level)}</option>
            ))}
          </NativeSelect>
          <span className="code-settings-hint">{text.codeSettingsPermissionHint}</span>
        </label>
        <label className="code-settings-row code-settings-row-stack">
          <span className="code-settings-label">{text.codeSettingsContextBudget}</span>
          <input
            className="code-settings-input code-settings-input-num"
            type="number"
            min={1000}
            max={1000000}
            step={1000}
            value={ai.contextBudgetTokens}
            onChange={(event) => setAi({ contextBudgetTokens: Math.round(clampNumber(event.target.value, 1000, 1_000_000, ai.contextBudgetTokens)) })}
          />
          <span className="code-settings-hint">{text.codeSettingsContextBudgetHint}</span>
        </label>
        <label className="code-settings-row code-settings-row-stack">
          <span className="code-settings-label">{text.codeSettingsMaxToolSteps}</span>
          <input
            className="code-settings-input code-settings-input-num"
            type="number"
            min={1}
            max={AGENT_STEP_CEILING}
            value={Math.min(ai.maxToolSteps, AGENT_STEP_CEILING)}
            onChange={(event) => setAi({ maxToolSteps: Math.round(clampNumber(event.target.value, 1, AGENT_STEP_CEILING, ai.maxToolSteps)) })}
          />
          <span className="code-settings-hint">{text.codeSettingsMaxToolStepsHint.replace('{max}', String(AGENT_STEP_CEILING))}</span>
        </label>
        <label className="code-settings-row code-settings-row-stack">
          <span className="code-settings-label">{text.codeSettingsMaxRepair}</span>
          <input
            className="code-settings-input code-settings-input-num"
            type="number"
            min={0}
            max={10}
            value={ai.maxRepairAttempts}
            onChange={(event) => setAi({ maxRepairAttempts: Math.round(clampNumber(event.target.value, 0, 10, ai.maxRepairAttempts)) })}
          />
          <span className="code-settings-hint">{text.codeSettingsMaxRepairHint}</span>
        </label>
        <fieldset className="code-settings-fieldset">
          <legend className="code-settings-label">{text.codeSettingsAutoVerify}</legend>
          <span className="code-settings-hint">{text.codeSettingsAutoVerifyHint}</span>
          <label className="code-settings-row code-settings-row-toggle">
            <input type="checkbox" checked={ai.autoVerify.typecheck} onChange={(event) => setAutoVerify({ typecheck: event.target.checked })} />
            <span className="code-settings-label">{text.codeSettingsVerifyTypecheck}</span>
          </label>
          <label className="code-settings-row code-settings-row-toggle">
            <input type="checkbox" checked={ai.autoVerify.lint} onChange={(event) => setAutoVerify({ lint: event.target.checked })} />
            <span className="code-settings-label">{text.codeSettingsVerifyLint}</span>
          </label>
          <label className="code-settings-row code-settings-row-toggle">
            <input type="checkbox" checked={ai.autoVerify.test} onChange={(event) => setAutoVerify({ test: event.target.checked })} />
            <span className="code-settings-label">{text.codeSettingsVerifyTest}</span>
          </label>
          <label className="code-settings-row code-settings-row-toggle">
            <input type="checkbox" checked={ai.autoVerify.build} onChange={(event) => setAutoVerify({ build: event.target.checked })} />
            <span className="code-settings-label">{text.codeSettingsVerifyBuild}</span>
          </label>
        </fieldset>
        <label className="code-settings-row code-settings-row-toggle">
          <input type="checkbox" checked={ai.planApprovalRequired} onChange={(event) => setAi({ planApprovalRequired: event.target.checked })} />
          <span className="code-settings-label">{text.codeSettingsPlanApproval}</span>
        </label>
        <span className="code-settings-hint">{text.codeSettingsPlanApprovalHint}</span>
        <label className="code-settings-row code-settings-row-toggle">
          <input type="checkbox" checked={ai.inlineSuggestions} onChange={(event) => setAi({ inlineSuggestions: event.target.checked })} />
          <span className="code-settings-label">{text.codeSettingsInlineSuggestions}</span>
        </label>
        <span className="code-settings-hint">{text.codeSettingsInlineSuggestionsHint}</span>
        <label className="code-settings-row code-settings-row-toggle">
          <input type="checkbox" disabled={!ai.inlineSuggestions} checked={ai.relatedSuggestions === true}
            onChange={event => setAi({ relatedSuggestions: event.target.checked })} />
          <span className="code-settings-label">Use related symbols</span>
        </label>
        <span className="code-settings-hint">In trusted projects, include up to 24 exported names from directly imported, open JS and TS files in inline requests.</span>
      </div>
    )
  }

  function renderTerminal(): React.JSX.Element {
    const terminal = draft.terminal
    return (
      <div className="code-settings-group">
        <label className="code-settings-row code-settings-row-stack">
          <span className="code-settings-label">{text.codeSettingsDefaultShell}</span>
          <NativeSelect
            className="code-settings-input"
            value={terminal.defaultShellId ?? ''}
            onChange={(event) => setTerminal({ defaultShellId: event.target.value === '' ? null : event.target.value })}
          >
            <option value="">{text.codeSettingsShellPlatform}</option>
            {shells.map((shell) => (
              <option key={shell.id} value={shell.id} disabled={!shell.available}>
                {shell.label}{shell.available ? '' : ` — ${shell.note ?? ''}`}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="code-settings-row">
          <span className="code-settings-label">{text.codeSettingsTermFontSize}</span>
          <input
            className="code-settings-input code-settings-input-num"
            type="number"
            min={8}
            max={28}
            step={0.5}
            value={terminal.fontSize}
            onChange={(event) => setTerminal({ fontSize: clampNumber(event.target.value, 8, 28, terminal.fontSize) })}
          />
        </label>
        <label className="code-settings-row code-settings-row-stack">
          <span className="code-settings-label">{text.codeSettingsScrollback}</span>
          <input
            className="code-settings-input code-settings-input-num"
            type="number"
            min={100}
            max={200000}
            step={100}
            value={terminal.scrollback}
            onChange={(event) => setTerminal({ scrollback: Math.round(clampNumber(event.target.value, 100, 200_000, terminal.scrollback)) })}
          />
          <span className="code-settings-hint">{text.codeSettingsScrollbackHint}</span>
        </label>
      </div>
    )
  }

  function renderGit(): React.JSX.Element {
    const git = draft.git
    return (
      <div className="code-settings-group">
        <label className="code-settings-row code-settings-row-toggle">
          <input type="checkbox" checked={git.confirmDiscard} onChange={(event) => setGit({ confirmDiscard: event.target.checked })} />
          <span className="code-settings-label">{text.codeSettingsConfirmDiscard}</span>
        </label>
        <label className="code-settings-row code-settings-row-toggle">
          <input type="checkbox" checked={git.confirmPush} onChange={(event) => setGit({ confirmPush: event.target.checked })} />
          <span className="code-settings-label">{text.codeSettingsConfirmPush}</span>
        </label>
        {/* Force-push is blocked in v1 (FR-CODE-069): shown as a fixed, read-only
            checkbox so the guarantee is visible but never toggleable. */}
        <label className="code-settings-row code-settings-row-toggle code-settings-row-locked">
          <input type="checkbox" checked readOnly disabled aria-disabled="true" />
          <span className="code-settings-label">{text.codeSettingsBlockForcePush}</span>
        </label>
        <span className="code-settings-hint">{text.codeSettingsBlockForcePushHint}</span>
      </div>
    )
  }
  function renderTasks(): React.JSX.Element {
    const tasks = draft.tasks
    return (
      <div className="code-settings-group">
        <p className="code-settings-hint">{text.codeSettingsTasksIntro}</p>
        <label className="code-settings-row code-settings-row-stack">
          <span className="code-settings-label">{text.codeSettingsMaxConcurrent}</span>
          <input
            className="code-settings-input code-settings-input-num"
            type="number"
            min={1}
            max={16}
            value={tasks.maxConcurrentTasks}
            onChange={(event) => setTasks({ maxConcurrentTasks: Math.round(clampNumber(event.target.value, 1, 16, tasks.maxConcurrentTasks)) })}
          />
          <span className="code-settings-hint">{text.codeSettingsMaxConcurrentHint}</span>
        </label>
        <label className="code-settings-row code-settings-row-stack">
          <span className="code-settings-label">{text.codeSettingsQueueLimit}</span>
          <input
            className="code-settings-input code-settings-input-num"
            type="number"
            min={0}
            max={64}
            value={tasks.queueLimit}
            onChange={(event) => setTasks({ queueLimit: Math.round(clampNumber(event.target.value, 0, 64, tasks.queueLimit)) })}
          />
          <span className="code-settings-hint">{text.codeSettingsQueueLimitHint}</span>
        </label>
      </div>
    )
  }

}
