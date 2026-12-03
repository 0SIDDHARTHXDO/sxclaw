/**
 * CodeInlineEditMenu — the FR-CODE-047 inline-edit action picker.
 *
 * Opened from the editor (Ctrl+I or the right-click "Edit with AI" action) with a
 * REAL selection. Picking an action or sending a free-form instruction hands the
 * selection to the coding agent exactly the way "Ask AI to Fix" does (FR-030): it
 * opens the AI dock in Agent mode, attaches the selection as a context block, and
 * SEEDS the composer with the instruction. Nothing is auto-sent and nothing is
 * written to the file — the user reviews the seeded prompt, runs it, and accepts
 * the agent's proposed patch in the Changes surface (RULE C).
 */

import { Mic } from 'lucide-react'
import { useRef, useState } from 'react'
import type { en } from '../locales/en'
import { useDialogFocus } from '../useDialogFocus'
import { useVoice } from '../useVoice'
import { useCodeStore } from './code-store'
import { useAIDockStore } from './ai-store'
import { useAgentStore } from './agent-store'
import { useAIActionStore } from './ai-action-store'
import type { EditorAIAction } from './ai-actions'
import {
  INLINE_EDIT_PRESETS,
  buildInlineEditInstruction,
  buildSelectionContextBlock,
  formatSelectionLocation,
  type InlineEditActionId,
  type InlineEditSelection
} from './inline-edit'

type LocalizedText = Record<keyof typeof en, string>

const ACTION_LABEL: Record<(typeof INLINE_EDIT_PRESETS)[number], keyof typeof en> = {
  explain: 'codeAIExplainSelection',
  improve: 'codeInlineEditImprove',
  refactor: 'codeAIRefactorCode',
  fix: 'codeAIFixCode',
  optimize: 'codeAIOptimizeCode',
  document: 'codeAIDocumentCode',
  tests: 'codeAIGenerateTests',
  convert: 'codeInlineEditConvert'
}

export function CodeInlineEditMenu({
  text,
  selection,
  onClose
}: {
  text: LocalizedText
  selection: InlineEditSelection
  onClose: () => void
}): React.JSX.Element {
  const [freeform, setFreeform] = useState('')
  const dialogRef = useRef<HTMLDivElement>(null)

  // Dictate the free-form instruction, sharing the app's one Web Speech hook.
  const voice = useVoice()

  // Real modal focus: focus lands on the first preset action, Tab is trapped
  // inside the menu, Escape closes, and focus is restored to the editor (the
  // trigger) on close — whether the user picks an action or cancels.
  useDialogFocus(true, onClose, dialogRef)

  const dispatch = (action: InlineEditActionId): void => {
    if (action === 'custom' || action === 'convert') {
      useCodeStore.getState().openAIDock()
      useAIDockStore.getState().setMode('agent')
      useAIDockStore.getState().addContext(buildSelectionContextBlock(selection))
      useAgentStore.getState().setPendingPrompt(buildInlineEditInstruction(action, selection, freeform))
      onClose()
      return
    }
    const mapped: EditorAIAction = action === 'improve' ? 'refactor' : action
    void useAIActionStore.getState().prepare(mapped, {
      file: selection.file,
      startLine: selection.startLine,
      endLine: selection.endLine,
      text: selection.text
    })
    onClose()
  }

  const diagnosticAction = (action: 'explain-error' | 'fix-build' | 'ask'): void => {
    void useAIActionStore.getState().prepare(action, {
      file: selection.file,
      startLine: selection.startLine,
      endLine: selection.endLine,
      text: selection.text
    })
    onClose()
  }

  const lines = selection.endLine - selection.startLine + 1
  const customReady = freeform.trim().length > 0

  return (
    <div className="code-dialog-overlay" role="presentation" onClick={onClose}>
      <div
        className="code-inline-edit"
        role="dialog"
        aria-modal="true"
        aria-label={text.codeInlineEditTitle}
        ref={dialogRef}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="code-inline-edit-head">
          <h2 className="code-inline-edit-title">{text.codeInlineEditTitle}</h2>
          <code className="code-inline-edit-loc">{formatSelectionLocation(selection)}</code>
          <span className="code-inline-edit-range">{text.codeInlineEditRange.replace('{count}', String(lines))}</span>
        </div>
        <p className="code-inline-edit-hint">{text.codeInlineEditHint}</p>

        <div className="code-inline-edit-actions">
          {INLINE_EDIT_PRESETS.map((action) => (
            <button
              key={action}
              className="code-inline-edit-action"
              onClick={() => dispatch(action)}
            >
              {text[ACTION_LABEL[action]]}
            </button>
          ))}
          <button type="button" className="code-inline-edit-action" data-action="explain-error" onClick={() => diagnosticAction('explain-error')}>
            {text.codeAIExplainError}
          </button>
          <button type="button" className="code-inline-edit-action" data-action="fix-build" onClick={() => diagnosticAction('fix-build')}>
            {text.codeAIFixBuildFailure}
          </button>
          <button type="button" className="code-inline-edit-action" data-action="ask" onClick={() => diagnosticAction('ask')}>
            {text.codeAIAskAboutSelection}
          </button>
        </div>

        <div className="code-inline-edit-custom">
          <textarea
            className="code-ai-input"
            value={freeform}
            placeholder={text.codeInlineEditCustomPlaceholder}
            aria-label={text.codeInlineEditCustomPlaceholder}
            rows={2}
            onChange={(event) => setFreeform(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && customReady) {
                event.preventDefault()
                dispatch('custom')
              }
            }}
          />
          {voice.error !== null && <p className="code-ai-voice-status" role="status">{voice.error}</p>}
          <div className="code-inline-edit-custom-actions">
            {voice.sttSupported && (
              <button
                className="code-ai-voicebtn"
                data-active={voice.listening}
                title={voice.starting ? text.voiceStarting : voice.listening ? text.voiceListening : text.voiceListen}
                aria-label={voice.starting ? text.voiceStarting : voice.listening ? text.voiceListening : text.voiceListen}
                onClick={() => {
                  if (voice.listening || voice.starting) {
                    voice.stopListening()
                    return
                  }
                  voice.startListening((spoken) => {
                    setFreeform((current) => (current.trim().length === 0 ? spoken : `${current} ${spoken}`))
                  })
                }}
              >
                <Mic size={15} />
              </button>
            )}
            <button
              className="code-inline-edit-send"
              onClick={() => dispatch('custom')}
              disabled={!customReady}
            >
              {text.codeInlineEditSend}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
