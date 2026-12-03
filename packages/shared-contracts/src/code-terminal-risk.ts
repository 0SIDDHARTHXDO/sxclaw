/**
 * Dangerous-command screen for agent-requested terminal execution
 * (PRDIDE FR-CODE-038, §10.2).
 *
 * Table-driven, never model-driven: a pattern match maps to a fixed verdict
 * and a human-readable reason. 'danger' ALWAYS requires explicit Allow-Once
 * consent regardless of session grants; 'caution' requires consent unless a
 * session grant covers the workspace; 'safe' still flows through the normal
 * permission level — this classifier only tightens, never loosens.
 *
 * The table is intentionally conservative; an unmatched command is 'safe'
 * here because LEVEL gating (read-only/propose/edit/execute) still applies.
 * A classifier miss loosens nothing below the level the user already set.
 */

export interface CommandPattern {
  readonly pattern: RegExp
  readonly level: 'caution' | 'danger'
  readonly reason: string
}

export const COMMAND_RISK_TABLE: readonly CommandPattern[] = [
  // Danger: destructive filesystem
  { pattern: /\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/i, level: 'danger', reason: 'recursive forced delete' },
  { pattern: /\brm\s+-r\s+\/(\s|$)/i, level: 'danger', reason: 'recursive delete from root' },
  { pattern: /\b(Remove-Item|rd|rmdir|del)\b.*(\/s|\/q|-Recurse|-Force)/i, level: 'danger', reason: 'recursive or forced deletion' },
  { pattern: /\bformat\s+[a-z]:/i, level: 'danger', reason: 'disk format' },
  { pattern: /\bmkfs\b/i, level: 'danger', reason: 'filesystem creation destroys data' },
  { pattern: /\bdd\s+if=/i, level: 'danger', reason: 'raw disk write' },
  { pattern: /%0\|%0/, level: 'danger', reason: 'fork bomb' },
  { pattern: /\bshutdown\b|\brestart-computer\b/i, level: 'danger', reason: 'system shutdown/restart' },
  { pattern: /\bcipher\s+\/w/i, level: 'danger', reason: 'secure wipe of free space' },
  { pattern: /\bbcdedit\b/i, level: 'danger', reason: 'boot configuration edit' },
  { pattern: /\breg\s+delete\s+hklm/i, level: 'danger', reason: 'registry deletion in HKLM' },
  { pattern: /\btakeown\b.*\bicacls\b|\bicacls\b.*\breset\b/i, level: 'danger', reason: 'permission takeover or reset' },
  { pattern: /\bSet-ExecutionPolicy\b/i, level: 'danger', reason: 'PowerShell execution policy change' },
  { pattern: /Invoke-Expression|Invoke-WebRequest.*\|\s*iex|curl[^|]*\|\s*(sh|bash)/i, level: 'danger', reason: 'download-and-execute pattern' },
  { pattern: /\bnet\s+user\b/i, level: 'danger', reason: 'user account modification' },
  // Danger: irreversible publish/destructive VCS
  { pattern: /\bgit\s+push\b.*(--force|-f\b)/i, level: 'danger', reason: 'force push rewrites remote history' },
  { pattern: /\bgit\s+reset\s+--hard\b/i, level: 'caution', reason: 'discards uncommitted changes' },
  { pattern: /\bgit\s+clean\s+-[a-z]*f/i, level: 'caution', reason: 'deletes untracked files' },
  { pattern: /\bnpm\s+publish\b/i, level: 'danger', reason: 'publishes a package publicly' },
  { pattern: /\bwrangler\s+deploy\b|\bvercel\s+deploy\b|\bnetlify\s+deploy\b/i, level: 'danger', reason: 'deploys to production' },
  { pattern: /\bdocker\s+system\s+prune\b/i, level: 'danger', reason: 'prunes Docker objects' },
  { pattern: /\bchmod\s+-R\s+777\b/i, level: 'danger', reason: 'world-writable recursive permissions' },
  { pattern: /\bchown\s+-R\b/i, level: 'caution', reason: 'recursive ownership change' },
  // Caution: environment/network mutation
  { pattern: /\b(npm|pnpm|yarn|pip|cargo|go)\s+(install|add|get|remove)\b/i, level: 'caution', reason: 'modifies dependencies' },
  { pattern: /\bsudo\b/i, level: 'caution', reason: 'elevated execution' },
  { pattern: /\b(ssh|scp|sftp|rsync)\b/i, level: 'caution', reason: 'remote host interaction' },
  { pattern: /\bsetx\b|\bexport\s+[A-Z_]+=/i, level: 'caution', reason: 'modifies environment variables' }
]

export interface CommandRisk {
  readonly level: 'safe' | 'caution' | 'danger'
  readonly matchedReason: string | null
}

/** Classify a raw command string against the table. First match wins. */
export function classifyTerminalCommand(command: string): CommandRisk {
  const normalised = command.trim()
  for (const entry of COMMAND_RISK_TABLE) {
    if (entry.pattern.test(normalised)) {
      return { level: entry.level, matchedReason: entry.reason }
    }
  }
  return { level: 'safe', matchedReason: null }
}
