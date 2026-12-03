// Now tab / Inspector (PRD §10.7). Answers "why", "what is it touching", and "what's next" in
// depth for the selected run. Four sections, all projected from the runtime store through the pure
// nowModel: Current step (title + full rationale), Access Ledger (grouped by kind — Files read /
// written, Apps controlled, Sites visited, Data sent off-device — each row with its residency glyph
// and count; written/sent rows carry a 2 px volt/iris left stripe; the off-device group is always
// present, because its emptiness is information), Next (the next step + why + "Then N more steps"),
// and Run facts (model, mode, agent profile, started at, cost). Presentation only — every value
// comes from nowModel / runsStore. Additive: not mounted anywhere yet (Increment I assembles it).
import { ResidencyGlyph } from '../aperture/ResidencyGlyph'
import { accessLedger, activeApproval, getRun, residencyGlyphKind, type Id, type RunStore } from '../runtime'
import {
  currentStep, ledgerGroups, nextStep, residencyWord, runFacts, thenMoreCount, thenMoreText,
} from './nowModel'
import { ApprovalCard } from './ApprovalCard'
import type { ApprovalScope, DenyChoice } from './approvalModel'

export interface NowTabProps {
  store: RunStore
  runId: Id
  /** Parent-resolved display label for the model id (ids alone are opaque); falls back to the id. */
  modelLabel?: string
  /** Parent-resolved display label for the agent profile id; falls back to the id. */
  profileLabel?: string
  /** §10.8: when the run is blocked on an approval, the Now tab mirrors the active Approval Card at
   *  the top. These forward the decision to the same handler the Approvals tab / Step Track use. */
  onApprove?: (approvalId: Id, opts: { editedPayload?: unknown; remember?: ApprovalScope }) => void
  onDeny?: (approvalId: Id, choice: DenyChoice) => void
  className?: string
}

function clockTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  } catch {
    return ''
  }
}

export function NowTab(props: NowTabProps): React.JSX.Element {
  const { store, runId, modelLabel, profileLabel, onApprove, onDeny, className } = props
  const cls = `ap-now${className ? ` ${className}` : ''}`
  const run = getRun(store, runId)
  if (!run) {
    return (
      <div className={`${cls} ap-now--empty`} role="region" aria-label="Now">
        <p className="ap-now-empty t-body-s">No run selected.</p>
      </div>
    )
  }
  const cur = currentStep(store, run)
  const nxt = nextStep(store, run)
  const more = thenMoreText(thenMoreCount(store, run))
  const groups = ledgerGroups(accessLedger(store, runId))
  const facts = runFacts(run, modelLabel, profileLabel)
  const approval = activeApproval(store, runId)
  return (
    <div className={cls} role="region" aria-label="Now — inspector">
      {approval ? (
        <section className="ap-now-sec ap-now-sec--approval">
          <ApprovalCard
            store={store}
            approval={approval}
            active
            {...(onApprove ? { onApprove } : {})}
            {...(onDeny ? { onDeny } : {})}
            className="ap-now-approval"
          />
        </section>
      ) : null}
      {cur ? (
        <section className="ap-now-sec">
          <h3 className="ap-now-sec-h t-caps-xs">Current step</h3>
          <p className="ap-now-step-title t-title-m">{cur.title}</p>
          {cur.rationale ? <p className="ap-now-step-why t-body-s">{cur.rationale}</p> : null}
        </section>
      ) : null}

      <section className="ap-now-sec">
        <h3 className="ap-now-sec-h t-caps-xs">Access Ledger</h3>
        <div className="ap-now-ledger">
          {groups.map((g) => (
            <div className="ap-now-group" key={g.key} data-kind={g.key}>
              <div className="ap-now-group-h">
                <span className="ap-now-group-label t-label-s">{g.label}</span>
                {g.empty ? null : <span className="ap-now-group-count t-mono-xs">{g.count}</span>}
              </div>
              {g.empty ? (
                <p className="ap-now-note t-body-s">{g.emptyText}</p>
              ) : (
                <ul className="ap-now-rows" role="list">
                  {g.items.map((item, i) => (
                    <li
                      className="ap-now-row"
                      key={`${g.key}-${i}`}
                      {...(g.stripe ? { 'data-stripe': g.stripe } : {})}
                    >
                      <ResidencyGlyph
                        residency={residencyGlyphKind(item.residency)}
                        size={12}
                        label={residencyWord(item.residency)}
                        className="ap-now-row-res"
                      />
                      <span className="ap-now-row-label t-body-s" title={item.label}>{item.label}</span>
                      {item.count > 1 ? <span className="ap-now-row-count t-mono-xs">×{item.count}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>
      {/* @APPEND-NOWTAB-NEXT */}
      {nxt ? (
        <section className="ap-now-sec">
          <h3 className="ap-now-sec-h t-caps-xs">Next</h3>
          <p className="ap-now-step-title t-title-m">{nxt.title}</p>
          {nxt.rationale ? <p className="ap-now-step-why t-body-s">{nxt.rationale}</p> : null}
          {more ? <p className="ap-now-more t-body-s">{more}</p> : null}
        </section>
      ) : null}

      <section className="ap-now-sec">
        <h3 className="ap-now-sec-h t-caps-xs">Run facts</h3>
        <dl className="ap-now-facts">
          <div className="ap-now-fact">
            <dt className="ap-now-fact-k t-body-s">Model</dt>
            <dd className="ap-now-fact-v t-body-s" data-residency={facts.local ? 'local' : 'cloud'}>{facts.modelLabel}</dd>
          </div>
          <div className="ap-now-fact">
            <dt className="ap-now-fact-k t-body-s">Mode</dt>
            <dd className="ap-now-fact-v t-body-s">{facts.modeWord}</dd>
          </div>
          <div className="ap-now-fact">
            <dt className="ap-now-fact-k t-body-s">Agent profile</dt>
            <dd className="ap-now-fact-v t-body-s">{facts.profileLabel}</dd>
          </div>
          <div className="ap-now-fact">
            <dt className="ap-now-fact-k t-body-s">Started</dt>
            <dd className="ap-now-fact-v t-body-s t-mono-xs">{clockTime(facts.startedAtMs)}</dd>
          </div>
          <div className="ap-now-fact">
            <dt className="ap-now-fact-k t-body-s">Cost</dt>
            <dd className="ap-now-fact-v t-body-s">{facts.costText}</dd>
          </div>
        </dl>
      </section>
    </div>
  )
}
