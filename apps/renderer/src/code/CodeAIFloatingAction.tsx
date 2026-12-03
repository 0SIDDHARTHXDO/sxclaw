/**
 * P0 — a non-layout-displacing AI action surface.
 *
 * When the AI dock is collapsed, editor actions still need a place for the context
 * disclosure, progress, answer and proposal review. This compact floating card is
 * not an editor group, does not change sidebar/editor widths, and disappears once
 * the action is dismissed. The same panel is used inside the dock when it is open.
 */

import type { en } from '../locales/en'
import { CodeAIActionPanel } from './CodeAIActionPanel'
import { useAIActionStore } from './ai-action-store'
import { usePatchStore } from './patch-store'
import { useMarketplaceStore } from './marketplace-store'

type LocalizedText = Record<keyof typeof en, string>

export function CodeAIFloatingAction({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const action = useAIActionStore((state) => state.action)
  const result = useAIActionStore((state) => state.result)
  const error = useAIActionStore((state) => state.error)
  const busy = useAIActionStore((state) => state.busy)
  const reviewOpen = useAIActionStore((state) => state.reviewOpen)
  const changesOpen = usePatchStore((state) => state.open)
  const marketplaceOpen = useMarketplaceStore((state) => state.open)
  if (changesOpen || marketplaceOpen) return null
  if (action === null && result === null && error === null && !busy && !reviewOpen) return null
  return (
    <aside className="code-ai-floating" aria-label={text.codeAIDock} data-state={busy ? 'busy' : 'ready'}>
      <CodeAIActionPanel text={text} />
    </aside>
  )
}
