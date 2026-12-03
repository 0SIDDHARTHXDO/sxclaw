// Custody Header (PRD §11.2, point 1). The 128 px header that opens the Computer screen and shows
// custody at its largest: a 48 px glyph in a 72 px surface.raised well, the state title (type.title.l),
// a one-line explanation (text.secondary), the controlling task as a link when there is one, and the
// state's primary control(s) on the right. Presentational: it renders custodyHeaderModel content and
// calls back with the chosen ComputerControl. The large-glyph morph (§11.2 point 7) is CustodyGlyph's
// own cross-fade; the title change is announced assertively (point 15) via an aria-live region.
import { CustodyGlyph } from '../aperture/CustodyGlyph'
import { Button } from '../primitives'
import { custodyHeaderContent, COMPUTER_CONTROL_LABEL, type ComputerControl, type HeaderControl } from './custodyHeaderModel'
import type { CustodyState } from '../aperture/custodyModel'
import './computer.css'

export interface CustodyHeaderProps {
  state: CustodyState
  /** Names the workspace in the scope-specific copy (e.g. "…In Research it asks first."). */
  workspaceName: string
  /** The controlling task, shown as a link while a control session exists. */
  taskTitle?: string
  /** Fired when a header control button is pressed. */
  onControl?: (control: ComputerControl) => void
  /** Fired when the controlling-task link is clicked. */
  onOpenTask?: () => void
  className?: string
}

/** The keyboard hint caps (Esc Esc / Ctrl+Enter) rendered inside a control button (§13.33). */
function KeyCaps({ keys }: { keys: readonly string[] }): React.JSX.Element {
  return (
    <span className="ap-computer-keys" aria-hidden="true">
      {keys.map((k, i) => (
        <kbd key={`${k}-${i}`} className="ap-computer-kbd">
          {k}
        </kbd>
      ))}
    </span>
  )
}

/* @APPEND-CUSTODY-HEADER */

export function CustodyHeader({
  state,
  workspaceName,
  taskTitle,
  onControl,
  onOpenTask,
  className,
}: CustodyHeaderProps): React.JSX.Element {
  const content = custodyHeaderContent(state, workspaceName)
  const rootStyle = { '--custody-color': content.color } as React.CSSProperties & Record<string, string>

  const controlButton = (c: HeaderControl): React.JSX.Element => (
    <Button
      key={c.control}
      variant={c.variant}
      size="m"
      onClick={() => onControl?.(c.control)}
      {...(c.keys ? { trailingIcon: <KeyCaps keys={c.keys} /> } : {})}
    >
      {COMPUTER_CONTROL_LABEL[c.control]}
    </Button>
  )

  return (
    <header className={`ap-computer-header${className ? ` ${className}` : ''}`} data-custody={state} style={rootStyle}>
      <div className="ap-computer-header-well">
        <CustodyGlyph state={state} size={48} />
      </div>
      <div className="ap-computer-header-live" aria-live="assertive">
        <h1 className="ap-computer-header-title">{content.title}</h1>
        <p className="ap-computer-header-explain">{content.explanation}</p>
        {content.showsTaskLink && taskTitle ? (
          <button type="button" className="ap-computer-header-task" onClick={() => onOpenTask?.()}>
            {taskTitle}
          </button>
        ) : null}
      </div>
      <div className="ap-computer-header-controls">{content.controls.map(controlButton)}</div>
    </header>
  )
}

