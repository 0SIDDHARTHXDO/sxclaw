import { create } from 'zustand'

/**
 * useActivity — the shell's honest answer to §496 / §339 "is anything running?".
 *
 * A shell-level, always-mounted listener (App.tsx) feeds this store from the
 * EXACT same `chat.onEvent` stream ChatPane/useChat consume (RULE A — nothing is
 * fabricated). Every ChatEvent carries a `turnId` (shared-contracts chatEventBase),
 * so a turn is "running" from its first streaming event (text/tool/usage) until
 * its terminal event ('completed' or 'error'). This is what lets the rail show a
 * background-activity dot AFTER you navigate away from Agent: ChatPane unmounts,
 * but the main-process turn keeps running and keeps broadcasting these events,
 * which the shell hears here.
 *
 * Honest bounds (RULE A): a turn that emits no event before completing never
 * lights (nothing to show), and `end()` on an id we never saw is a safe no-op.
 * We track real turn ids only — no timers, no fabricated "reconnecting"/count.
 */
interface ActivityState {
  readonly activeTurnIds: readonly string[]
  readonly begin: (turnId: string) => void
  readonly end: (turnId: string) => void
}

export const useActivity = create<ActivityState>((set) => ({
  activeTurnIds: [],
  begin: (turnId) =>
    set((state) =>
      state.activeTurnIds.includes(turnId)
        ? state
        : { activeTurnIds: [...state.activeTurnIds, turnId] }
    ),
  end: (turnId) =>
    set((state) =>
      state.activeTurnIds.includes(turnId)
        ? { activeTurnIds: state.activeTurnIds.filter((id) => id !== turnId) }
        : state
    )
}))
