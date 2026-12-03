/**
 * Session G — the editor AI action surface inside the AI dock.
 *
 * Shows the disclosure before a call, the real answer/proposal result, and the
 * real next actions (review a proposal, run tests/build through the existing
 * task services). No result is fabricated; an error or no-model state is shown
 * with the actual cause.
 */

import { Check, FileDiff, FlaskConical, Hammer, LoaderCircle, Sparkles, X } from 'lucide-react'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import { useCodeStore } from './code-store'
import { useAIDockStore } from './ai-store'
import { useAIActionStore } from './ai-action-store'
import { usePatchStore } from './patch-store'
import { CodeAIContextReview } from './CodeAIContextReview'
import { editorAIAction } from './ai-actions'

type LocalizedText = Record<keyof typeof en, string>

export function CodeAIActionPanel({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const action = useAIActionStore((state) => state.action)
  const bundle = useAIActionStore((state) => state.bundle)
  const reviewOpen = useAIActionStore((state) => state.reviewOpen)
  const busy = useAIActionStore((state) => state.busy)
  const error = useAIActionStore((state) => state.error)
  const result = useAIActionStore((state) => state.result)
  const proposalPatchId = result?.result.kind === 'proposal' ? result.result.patchId : null
  const patchStatus = usePatchStore((state) =>
    proposalPatchId === null ? undefined : state.patches.find((patch) => patch.id === proposalPatchId)?.status
  )
  const run = useAIActionStore((state) => state.run)
  const cancel = useAIActionStore((state) => state.cancel)
  const dismiss = useAIActionStore((state) => state.dismiss)
  const modelRef = useAIDockStore((state) => state.modelRef)
  const models = useAIDockStore((state) => state.models)
  const activeModel = modelRef === null ? undefined : models.find((model) => model.ref === modelRef)
  const modelLabel = activeModel === undefined ? null : `${activeModel.providerLabel} · ${activeModel.modelId}`

  if (action === null && result === null && error === null) return null
  const definition = action === null ? null : editorAIAction(action)
  const title = definition === null ? text.codeAIActions : text[definition.labelKey]

  if (reviewOpen && bundle !== null && action !== null) {
    return (
      <CodeAIContextReview
        title={title}
        modelLabel={modelLabel}
        bundle={bundle}
        busy={busy}
        canRun={modelRef !== null}
        error={error === null ? null : `${error.error.what}: ${error.error.why}`}
        onRun={() => void run()}
        onCancel={cancel}
        text={text}
      />
    )
  }

  if (busy) {
    return (
      <div className="code-ai-action-card" data-state="running" aria-busy="true">
        <LoaderCircle size={14} className="code-spin" />
        <span>{fill(text.codeAIRunningAction, { action: title })}</span>
      </div>
    )
  }

  if (result !== null) {
    if (result.result.kind === 'answer') {
      return (
        <section className="code-ai-action-card" data-state="answer" data-action={result.action}>
          <header>
            <Sparkles size={13} aria-hidden="true" />
            <strong>{text[editorAIAction(result.action).labelKey]}</strong>
            <button type="button" className="code-icon-button" onClick={dismiss} aria-label={text.codeAIDismissResult}>
              <X size={12} />
            </button>
          </header>
          <div className="code-ai-answer-body">{result.result.text}</div>
          <small className="code-ai-action-context">
            {fill(text.codeAIContextUsed, { count: String(result.result.context.items.length), tokens: String(result.result.context.estimatedTokens) })}
          </small>
        </section>
      )
    }
    const proposal = result.result
    return (
      <section className="code-ai-action-card" data-state="proposal" data-action={result.action} data-patch-id={proposal.patchId}>
        <header>
          <FileDiff size={13} aria-hidden="true" />
          <strong>{title}</strong>
          {patchStatus !== undefined && <span className="code-ai-patch-status" data-status={patchStatus}>{patchStatus}</span>}
          <button type="button" className="code-icon-button" onClick={dismiss} aria-label={text.codeAIDismissResult}>
            <X size={12} />
          </button>
        </header>
        <p className="code-ai-answer-body">{proposal.summary}</p>
        <ul className="code-ai-proposal-files">
          {proposal.files.map((file) => (
            <li key={file.path} data-change={file.change}>
              <code>{file.path}</code>
              <span>{file.change}</span>
              <small>+{file.addedLines} −{file.removedLines}</small>
            </li>
          ))}
        </ul>
        {proposal.issues.length > 0 && (
          <p className="code-ai-review-error" role="alert">
            {fill(text.codeAIProposalIssues, { count: String(proposal.issues.length) })}
          </p>
        )}
        <div className="code-ai-action-actions">
          <button
            type="button"
            className="code-primary-button"
            onClick={() => { if (proposalPatchId) void usePatchStore.getState().previewInline(proposalPatchId, true) }}
          >
            <Check size={12} /> {text.codeAIReviewChanges}
          </button>
          <button
            type="button"
            className="code-secondary-button"
            onClick={() => {
              useCodeStore.getState().setBottomTab('tests')
              void window.desktopApi.tests.start({ suiteIds: null })
            }}
          >
            <FlaskConical size={12} /> {text.codeAIRunTests}
          </button>
          <button
            type="button"
            className="code-secondary-button"
            onClick={() => {
              useCodeStore.getState().setBottomTab('build')
              void window.desktopApi.build.start({ configuration: 'debug' })
            }}
          >
            <Hammer size={12} /> {text.codeAIRunBuild}
          </button>
        </div>
        <small className="code-ai-action-context">
          {fill(text.codeAIContextUsed, { count: String(proposal.context.items.length), tokens: String(proposal.context.estimatedTokens) })}
        </small>
      </section>
    )
  }

  return (
    <div className="code-ai-action-card" data-state="error" role="alert">
      <span>{error === null ? text.codeAIProviderRequired : `${error.error.what}: ${error.error.why}`}</span>
      <button type="button" className="code-text-button" onClick={dismiss}>{text.codeAIDismissResult}</button>
    </div>
  )
}
