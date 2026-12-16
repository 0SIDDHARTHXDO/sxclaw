import { useId, useRef } from 'react'
import { ArrowRightFromLine, Braces, ChevronDown, FileInput, Variable } from 'lucide-react'
import type { ProjectRefactorInput } from '@openassist/shared-contracts'

type Action = ProjectRefactorInput['action']
const icons = { move: ArrowRightFromLine, extractFunction: Braces, extractConstant: Variable, fixImports: FileInput }

export function ProjectRefactorMenu({ labels, title, disabled, invoke }: {
  labels: Record<Action, string>
  title: string
  disabled: boolean
  invoke: (action: Action) => void
}): React.JSX.Element {
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  return <>
    <button className="code-text-button rr-trigger" type="button" popoverTarget={id} disabled={disabled}
      onClick={event => {
        const box = event.currentTarget.getBoundingClientRect()
        if (!panel.current) return
        panel.current.style.left = Math.max(8, Math.min(window.innerWidth - 284, box.left)) + 'px'
        panel.current.style.top = Math.max(8, Math.min(window.innerHeight - 190, box.bottom + 5)) + 'px'
      }}>
      {title}<ChevronDown size={13} aria-hidden />
    </button>
    <div className="rr-picker" id={id} ref={panel} popover="auto" role="group" aria-label={title}>
      {(Object.keys(icons) as Action[]).map(action => {
        const Icon = icons[action]
        return <button key={action} type="button" onClick={() => {
          panel.current?.hidePopover()
          invoke(action)
        }}>
          <Icon size={15} aria-hidden />{labels[action]}
        </button>
      })}
    </div>
  </>
}
