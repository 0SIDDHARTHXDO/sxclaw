/** Pure trust-bar activity projection. It counts only active turns with a real ID. */
export function activeRunCount(chatTurnIds: readonly string[], codeRunning: boolean, codeTurnId: string | null): number {
  return chatTurnIds.length + (codeRunning && codeTurnId !== null ? 1 : 0)
}
