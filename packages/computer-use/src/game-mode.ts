export interface GameModeGate {
  readonly allowed: boolean
  readonly reason: string
}

const ALLOWLIST = new Set<string>()

/** Game mode is deny-by-default. Titles must be explicitly allowlisted. Anti-cheat titles never run. */
export function gateGameMode(title: string, antiCheatDetected: boolean): GameModeGate {
  if (antiCheatDetected) {
    return { allowed: false, reason: 'Anti-cheat detected. Game mode stops rather than evades.' }
  }
  const key = title.trim().toLowerCase()
  if (!ALLOWLIST.has(key)) {
    return { allowed: false, reason: 'Game mode is allow-list only in this build.' }
  }
  return { allowed: true, reason: 'allowlisted' }
}

export function twoRateController(inputHz: number): { planningHz: number; actuationHz: number } {
  return {
    planningHz: Math.min(2, Math.max(0.5, inputHz / 30)),
    actuationHz: Math.min(60, Math.max(10, inputHz))
  }
}
