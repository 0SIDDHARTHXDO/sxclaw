/**
 * Restore points.
 *
 * §47 requires a restore point before every MEDIUM-or-above system change, and
 * §48's safety checklist repeats it. The rule exists because the engine makes
 * changes it cannot read back: installing a package, editing a registry key,
 * disabling a startup item, changing a driver. For those, "verify with Tier A/B
 * evidence" proves the change happened but cannot prove it is reversible.
 *
 * THE HONEST PART. A restore point is a *Windows System Restore* point, and on
 * many machines that facility is simply off — it is disabled by default on
 * Windows 10/11 for non-system drives and is frequently off for the system
 * drive too, especially after an in-place upgrade. `Checkpoint-Computer`
 * succeeds quietly in some of those configurations and does nothing. So this
 * module never reports "protected" from the exit code of a command. It asks
 * first, and when the facility is unavailable it says so plainly and lets the
 * caller decide whether to proceed.
 *
 * That distinction is the whole point. An engine that believes it took a
 * restore point when System Restore was disabled has all the confidence of a
 * backup with none of the recovery — which is worse than knowing it has none,
 * because it will take risks it should refuse.
 */

import type { ExecVector } from './adapters-real'
import { defaultExecVector } from './adapters-real'

/**
 * Whether this machine can actually take a restore point.
 *
 * `available: false` is a normal, expected answer, not an error.
 */
export interface RestoreCapability {
  readonly available: boolean
  /** Plain-language reason, suitable for showing a user. */
  readonly reason: string
  /** True when System Restore is switched off for the system drive. */
  readonly disabledByPolicy: boolean
  /** Free space on the system volume, in bytes, when it could be read. */
  readonly freeBytes: number | null
}

export interface RestorePoint {
  readonly ok: boolean
  readonly sequenceNumber: number | null
  readonly description: string
  readonly createdAt: number | null
  /** Set when `ok` is false. */
  readonly error: string | null
}

/**
 * Risk levels that warrant a restore point.
 *
 * `low` is excluded deliberately: taking a checkpoint before writing a scratch
 * file is pure overhead, and an engine that checkpoints constantly trains the
 * user to dismiss the prompts that matter.
 */
const CHECKPOINT_RISKS: ReadonlySet<string> = new Set(['medium', 'high', 'critical'])

export function requiresRestorePoint(risk: string): boolean {
  return CHECKPOINT_RISKS.has(risk)
}

/**
 * Something that ends one command and begins the next.
 *
 * Every rule anchors here, because a verb is only a verb when it STARTS a
 * command. Without it, a commit message reading "install the thing" or a source
 * file containing the word would trigger a checkpoint.
 */
const SEGMENT = '(?:^|[;&|]\\s*)'

/**
 * Launcher tokens that may sit between the segment start and the real program.
 *
 * `python -m pip install` and `py -3 -m pip install` are both package installs,
 * and an earlier version of these rules missed BOTH because it demanded the
 * manager name be the very first token. The list is deliberately closed and
 * short — this is not "anything may precede the verb", which would let free text
 * masquerade as a command.
 */
const LAUNCHER = '(?:(?:sudo|env|python[0-9.]*|py|pyw|powershell|pwsh)[ \\t]+(?:-[A-Za-z0-9]+[ \\t]+)*)?'

/**
 * Package managers whose verb installs, removes, or upgrades software.
 *
 * `pip[0-9.]*` is written with an explicit boundary-free tail on purpose: it
 * matches `pip`, `pip3`, `pip3.11`. `pipx` is listed separately because it is a
 * DIFFERENT program, and a bare `pip` alternative would match the first three
 * characters of `pipx` and then fail — silently, since regex alternation just
 * moves on. That is how `pipx install black` was missed.
 *
 * `apt`/`brew`/`dnf` and friends are included because the hosts this engine can
 * drive are not all Windows, and the rule table is shared across them.
 */
const MANAGERS =
  'winget|chocolatey|choco|scoop|pipx|pip[0-9.]*|npm|pnpm|yarn|bun|' +
  'dotnet|cargo|gem|composer|apt-get|apt|dnf|yum|brew|pacman|zypper|apk|snap|flatpak'

/**
 * Commands that change machine configuration rather than project files.
 *
 * This is the distinction that makes checkpoints worth taking. Writing source
 * code is reversible — it is in version control, and the engine can undo it.
 * Installing a package, editing the registry, disabling a service, or changing
 * a driver is not reversible by the engine, and those are exactly the actions
 * Windows System Restore exists to make recoverable.
 *
 * THE BOUNDARY RULE. A `\b` written once at the end of a parenthesised
 * alternation applies to every branch, and it silently kills any branch that
 * ends in punctuation — `format c:` ends in a colon, so `\b` after it can never
 * be satisfied against the following space. That defect has now appeared three
 * separate times in this codebase. Every rule below therefore carries its
 * boundary INSIDE the branch that needs it, and never at group level. The
 * command table in `restore.test.ts` is what proves it, because a dead branch
 * fails no test that only ever checks the branches that work.
 */
const SYSTEM_CHANGE_PATTERNS: readonly { readonly id: string; readonly pattern: RegExp }[] = [
  {
    id: 'package-install',
    pattern: new RegExp(`${SEGMENT}${LAUNCHER}(?:${MANAGERS})[ \\t]+(?:install|add|i|upgrade)\\b`, 'i')
  },
  {
    id: 'package-remove',
    pattern: new RegExp(`${SEGMENT}${LAUNCHER}(?:${MANAGERS})[ \\t]+(?:uninstall|remove|rm|purge)\\b`, 'i')
  },
  // `npm update -g` and `pip install --user` write outside the project.
  //
  // The global flag is what makes a package operation machine-wide rather than
  // project-local, and project-local is reversible — `git checkout` restores
  // node_modules, and taking a checkpoint before every `npm update` is the
  // over-checkpointing failure this module's header warns about. Matching the
  // FLAG rather than the verb is what keeps that line in the right place.
  {
    id: 'global-package',
    pattern: new RegExp(
      `${SEGMENT}${LAUNCHER}(?:${MANAGERS})[ \\t]+[^\\n;&|]{0,60}?(?:-g|--global|--user)(?=[ \\t]|$|[;&|])|` +
      `${SEGMENT}${LAUNCHER}(?:${MANAGERS})[ \\t]+[^\\n;&|]{0,60}?--location[ \\t]+global\\b`,
      'i'
    )
  },
  // `go get` and `go install` fetch code from the network and put it on the
  // machine; `go get` is listed apart from the manager table because `get` is
  // not a generic install verb (`npm get` READS a config value).
  { id: 'go-fetch', pattern: new RegExp(`${SEGMENT}go[ \\t]+(?:get|install)\\b`, 'i') },
  // `dotnet tool install -g x` and `dotnet workload install x` bury the verb
  // one token deeper than the manager table allows.
  {
    id: 'dotnet-subcommand',
    pattern: new RegExp(`${SEGMENT}dotnet[ \\t]+(?:tool|workload|nuget)[ \\t]+(?:install|update|add|remove|uninstall)\\b`, 'i')
  },
  // A Windows Installer package. The optional path prefix catches the fully
  // qualified `C:\Windows\System32\msiexec.exe` spelling; it cannot span a
  // space, so it cannot swallow an unrelated command that happens to precede.
  {
    id: 'msi-install',
    pattern: new RegExp(`${SEGMENT}(?:[A-Za-z]:[\\\\/][^\\s;&|]*[\\\\/])?msiexec(?:\\.exe)?[ \\t]+(?:/[iIxX]|/package|/uninstall|/update)\\b`)
  },
  // The PowerShell module/feature installers, which are the documented way to
  // add a capability to Windows and are not in any package-manager table.
  //
  // The lookahead requires WHITESPACE AND AN ARGUMENT, not a word boundary and
  // not end-of-string. A hyphen is a non-word character, so `\b` matches
  // between `install` and `-module`, and a file named `install-module` in a
  // workspace would be flagged as a system change. Requiring a real argument
  // matches how these cmdlets are actually invoked — every one of them takes a
  // name — and removes both that false positive and the bare-token one.
  {
    id: 'windows-feature',
    pattern: new RegExp(
      `${SEGMENT}(?:Install-(?:Package|Module|WindowsFeature|WindowsUpdate)|` +
      `Enable-WindowsOptionalFeature|Enable-WindowsFeature|Add-WindowsCapability)[ \\t]+[^\\s;&|]`,
      'i'
    )
  },
  // Build tools whose `install` target writes outside the project tree.
  // Bounded to the current command segment so a following line cannot supply
  // the word.
  {
    id: 'build-install',
    pattern: new RegExp(`${SEGMENT}(?:make|gmake|gradle|gradlew|mvn|mvnw|ant|cmake)[ \\t]+[^\\n;&|]{0,80}?\\binstall\\b`, 'i')
  },
  // Persistent environment changes. Not covered by System Restore, which is
  // why they are worth flagging: a bad PATH edit is exactly the change a user
  // cannot easily unwind and would want a checkpoint before.
  {
    id: 'env-change',
    pattern: new RegExp(
      `${SEGMENT}(?:setx[ \\t]+|[A-Za-z.\\[\\]]*SetEnvironmentVariable\\b|` +
      `New-ItemProperty[ \\t]+[^\\n;&|]*Environment\\b|` +
      `Set-ItemProperty[ \\t]+[^\\n;&|]*Environment\\b)`,
      'i'
    )
  },
  {
    id: 'registry-write',
    pattern: new RegExp(
      `${SEGMENT}(?:reg(?:\\.exe)?[ \\t]+(?:add|delete|import|restore)\\b|` +
      `Set-ItemProperty|New-ItemProperty|Remove-ItemProperty|New-ItemProperty|` +
      `Set-Item[ \\t]+[^\\n;&|]*HKLM|Set-Item[ \\t]+[^\\n;&|]*HKCU|` +
      `New-PSDrive[ \\t]+[^\\n;&|]*HKLM)`,
      'i'
    )
  },
  {
    id: 'service-change',
    pattern: new RegExp(
      `${SEGMENT}(?:sc(?:\\.exe)?[ \\t]+(?:config|create|delete|start|stop|failure)\\b|` +
      `Set-Service|New-Service|Remove-Service|Stop-Service|Start-Service|` +
      `Restart-Service|Register-Service|` +
      `net[ \\t]+(?:stop|start|pause|continue|config)[ \\t]+[A-Za-z])`,
      'i'
    )
  },
  { id: 'firewall-change', pattern: new RegExp(`${SEGMENT}netsh[ \\t]+(?:advfirewall|firewall|interface|winsock)\\b`, 'i') },
  { id: 'driver-change', pattern: new RegExp(`${SEGMENT}(?:pnputil|devcon)(?:\\.exe)?\\b`, 'i') },
  { id: 'power-scheme', pattern: new RegExp(`${SEGMENT}powercfg(?:\\.exe)?\\b`, 'i') },
  {
    id: 'startup-change',
    pattern: new RegExp(
      `${SEGMENT}(?:schtasks(?:\\.exe)?[ \\t]+/(?:create|change|delete)|` +
      `Register-ScheduledTask|Unregister-ScheduledTask|bcdedit(?:\\.exe)?\\b|` +
      `New-ItemProperty[ \\t]+[^\\n;&|]*\\\\Run\\b)`,
      'i'
    )
  },
  // Every branch carries its own boundary. `format c:` ends in a colon, so a
  // shared trailing `\b` would make it unreachable — which is precisely the
  // defect this rule was written to fix.
  {
    id: 'disk-change',
    pattern: new RegExp(
      `${SEGMENT}(?:(?:diskpart|format-volume|New-Partition|Resize-Partition|` +
      `Clear-Disk|Initialize-Disk|Remove-Partition|Set-Disk)\\b|` +
      `format(?:\\.com)?[ \\t]+[A-Za-z]:)`,
      'i'
    )
  }
]

/**
 * Would running this command change machine configuration?
 *
 * Returns the matching rule ids, so the audit entry can say WHY a checkpoint
 * was taken rather than just that one was.
 */
export function systemChangeRules(command: string): readonly string[] {
  const hits: string[] = []
  for (const entry of SYSTEM_CHANGE_PATTERNS) {
    if (entry.pattern.test(command)) hits.push(entry.id)
  }
  return hits
}

/**
 * Verbs that destroy data rather than configuration.
 *
 * A restore point does not bring back a deleted file tree — System Restore
 * covers the system, not the user's documents. These are therefore ranked
 * ABOVE the checkpoint level, so the caller can see that a checkpoint is not
 * sufficient protection for them.
 *
 * Every branch carries its own boundary. `del /s /q` and `format c:` both end
 * in punctuation-adjacent tokens, and a group-level `\b` after them is
 * unsatisfiable — the third occurrence of that defect in this codebase, and
 * the one that made this rule return `low` for `format c: /y` while a
 * neighbouring branch (`rm -rf /`) worked fine.
 */
const DESTRUCTIVE_PATTERN =
  /(?:^|[;&|]\s*)(?:rm[ \t]+-[A-Za-z]*[rf][A-Za-z]*\b|del[ \t]+\/[a-z]*[sfq]|Remove-Item\b[^\n;&|]{0,120}-Recurse|format(?:\.com)?[ \t]+[A-Za-z]:|diskpart(?:\s|$)|Clear-Disk\b|Initialize-Disk\b|rmdir[ \t]+\/s|cipher[ \t]+\/w)/i

/**
 * Destructive-command families, for the audit trail.
 *
 * A restore point does not undo `rm -rf` — System Restore covers the system,
 * not the user's files — so for these the record must name the family rather
 * than merely note that a checkpoint was attempted. Derived from
 * `DESTRUCTIVE_PATTERN` above so the two cannot drift: the classifier and the
 * rule table are two views of one decision, not two independent opinions.
 *
 * `diskpart` is treated as destructive in EVERY form, including `diskpart /s
 * script.txt`. That is a deliberate fail-closed choice: the script's contents
 * are not visible in the command text, so the command that erases a partition
 * and the command that merely lists disks are indistinguishable from the
 * string alone. Ranking the unknown case `high` costs a confirmation prompt;
 * ranking it `low` costs the user their data.
 */
const DESTRUCTIVE_PROBE = new RegExp(DESTRUCTIVE_PATTERN.source, 'i')

export function destructiveCommandRules(command: string): readonly string[] {
  if (!DESTRUCTIVE_PROBE.test(command)) return []
  const families: { readonly id: string; readonly pattern: RegExp }[] = [
    { id: 'recursive-delete', pattern: /(?:^|[;&|]\s*)(?:rm[ \t]+-[A-Za-z]*[rf]|del[ \t]+\/[a-z]*[sfq]|Remove-Item\b[^\n;&|]{0,120}-Recurse|rmdir[ \t]+\/s)/i },
    { id: 'volume-format', pattern: /(?:^|[;&|]\s*)format(?:\.com)?[ \t]+[A-Za-z]:/i },
    { id: 'disk-wipe', pattern: /(?:^|[;&|]\s*)(?:diskpart(?:\s|$)|Clear-Disk\b|Initialize-Disk\b|cipher[ \t]+\/w)/i }
  ]
  // A command can belong to more than one family; the union is what the audit
  // entry reports, so an entry for `rm -rf /dir && format c:` names both.
  return families.filter((family) => family.pattern.test(command)).map((family) => family.id)
}

/**
 * Classify a command's risk from its own text.
 *
 * Read-only commands are `low` and need nothing. A system-modifying command is
 * `medium` at minimum — the level at which §47 requires a restore point — and
 * the destructive verbs in `INJECTION_PATTERNS`-adjacent territory are higher.
 *
 * ORDER MATTERS, and it is destructive-first. An earlier version tested the
 * read-only head first with `^`, so `dir && format c:` was classified `low` on
 * the strength of its first token while its second token erased a disk. A
 * command's risk is the risk of its WORST segment, so the highest-severity test
 * runs before any test that can only lower the answer.
 */
export function classifyCommandRisk(command: string): 'low' | 'medium' | 'high' {
  if (DESTRUCTIVE_PATTERN.test(command)) return 'high'
  // A read-only probe changes nothing. Anchored to a SEGMENT, not to the head
  // of the string, so `npm ci && dir` is still recognised through its real verb.
  if (new RegExp(`${SEGMENT}(?:dir|ls|cat|type|Get-|where|which|echo|head|tail|wc)\\b`, 'i').test(command)) {
    // ...but only when the whole command is read-only. A read-only segment
    // followed by a mutating one is not a read-only command.
    if (systemChangeRules(command).length === 0) return 'low'
  }
  if (systemChangeRules(command).length > 0) return 'medium'
  return 'low'
}


/**
 * The PowerShell probe.
 *
 * Deliberately read-only: it interrogates System Restore state and shadow
 * storage, and returns a small JSON object. It changes nothing, so asking the
 * question is always safe.
 *
 * WHY IT REPORTS THREE VALUES AND NOT A BOOLEAN. An earlier version of this
 * returned `available: true` unless the registry said `DisableSR = 1`. Measured
 * on a real machine, that was wrong: `DisableSR` was simply ABSENT (the
 * default, meaning "not configured"), zero restore points existed, and the
 * shadow-storage query failed — and the probe still claimed "System Protection
 * is on". Absence of evidence is not evidence of protection. This version
 * distinguishes the three states explicitly, and the caller treats anything
 * short of a positive confirmation as unavailable.
 */
const PROBE_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$disabled = $null
try {
  $key = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore'
  $v = (Get-ItemProperty -Path $key -Name DisableSR -ErrorAction Stop).DisableSR
  if ($v -ne $null) { $disabled = [int]$v -eq 1 }
} catch {}
$free = $null
try {
  $d = Get-PSDrive -Name ($env:SystemDrive.TrimEnd(':'))
  $free = [int64]$d.Free
} catch {}
# Can we actually enumerate restore points? A permission failure here means we
# cannot confirm the facility works, which is NOT the same as it working.
$points = $null
try {
  $p = @(Get-ComputerRestorePoint -ErrorAction Stop)
  $points = $p.Count
} catch {}
# Shadow storage on the system volume is what System Restore consumes. Its
# presence is evidence the facility is provisioned; other components (Windows
# Update, Backup) can also create it, so it is corroboration, not proof.
$shadow = $null
try {
  $s = @(Get-CimInstance -ClassName Win32_ShadowStorage -ErrorAction Stop)
  $shadow = $s.Count
} catch {}
@{ disabled = $disabled; freeBytes = $free; points = $points; shadow = $shadow } | ConvertTo-Json -Compress
`.trim()

/**
 * Run a PowerShell script body through the shared exec vector.
 *
 * Uses the project's argument-vector exec rather than a private spawn: the
 * script text goes as a single `-Command` argument, never as a shell string, so
 * there is no quoting layer for an attacker to escape. The vector is injectable
 * so tests can drive the state machine without touching System Restore.
 */
async function runPowerShell(
  vector: ExecVector,
  script: string,
  timeoutMs: number
): Promise<{ code: number; stdout: string; stderr: string }> {
  const outcome = await vector(
    'powershell',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { timeoutMs }
  ).catch((error: unknown) => ({
    code: -1,
    stdout: '',
    stderr: error instanceof Error ? error.message : String(error)
  }))
  return outcome
}

/**
 * Ask whether this machine can take a restore point.
 *
 * Never throws. A machine that cannot answer is reported as unavailable with
 * the reason, because the caller's safe action is the same either way.
 */
export async function restoreCapability(
  vector: ExecVector = defaultExecVector
): Promise<RestoreCapability> {
  const outcome = await runPowerShell(vector, PROBE_SCRIPT, 15_000)
  if (outcome.code !== 0 && outcome.stdout.trim().length === 0) {
    return {
      available: false,
      reason: `Could not query System Restore state: ${outcome.stderr.trim().slice(0, 200) || 'no output'}`,
      disabledByPolicy: false,
      freeBytes: null
    }
  }

  interface ProbeResult {
    readonly disabled?: unknown
    readonly freeBytes?: unknown
    readonly points?: unknown
    readonly shadow?: unknown
  }
  let parsed: ProbeResult = {}
  try {
    parsed = JSON.parse(outcome.stdout.trim()) as ProbeResult
  } catch {
    return {
      available: false,
      reason: 'System Restore state could not be parsed.',
      disabledByPolicy: false,
      freeBytes: null
    }
  }

  const disabled = parsed.disabled === true
  const freeBytes = typeof parsed.freeBytes === 'number' && Number.isFinite(parsed.freeBytes)
    ? parsed.freeBytes
    : null
  // `null` means the query failed or was denied; a number means we really read it.
  const points = typeof parsed.points === 'number' ? parsed.points : null
  const shadow = typeof parsed.shadow === 'number' ? parsed.shadow : null

  if (disabled) {
    return {
      available: false,
      reason: 'System Protection is switched off for this drive, so Windows cannot create a restore point.',
      disabledByPolicy: true,
      freeBytes
    }
  }

  // A gigabyte is the practical floor: Windows refuses to create a shadow copy
  // without room for it, and a checkpoint that silently fails is worse than a
  // clear refusal.
  if (freeBytes !== null && freeBytes < 1_073_741_824) {
    return {
      available: false,
      reason: `Only ${(freeBytes / 1_073_741_824).toFixed(2)} GB free on the system drive — too little for a restore point.`,
      disabledByPolicy: false,
      freeBytes
    }
  }

  // FAIL CLOSED. `DisableSR` being absent means "not configured", which is not
  // "enabled". The only affirmative evidence that this machine can take a
  // restore point is either an existing point, or shadow storage that System
  // Restore can consume. Anything else — including an Access-denied query —
  // reports unavailable, because a caller that believes it is protected when it
  // is not will take a risk it should have refused.
  const confirmed = (points !== null && points > 0) || (shadow !== null && shadow > 0)
  if (!confirmed) {
    const couldNotRead = points === null && shadow === null
    return {
      available: false,
      reason: couldNotRead
        ? 'System Restore state could not be read (the query was denied), so whether a restore point can be taken is unknown. Treat as unavailable.'
        : 'No restore points exist and no shadow storage is configured for System Restore, so taking a restore point is likely to fail. Run once elevated, or enable System Protection, to confirm.',
      disabledByPolicy: disabled,
      freeBytes
    }
  }

  return {
    available: true,
    reason:
      points !== null && points > 0
        ? `System Restore is confirmed working (${points} existing point${points === 1 ? '' : 's'}).`
        : 'Shadow storage for System Restore is configured.',
    disabledByPolicy: false,
    freeBytes
  }
}

const DESCRIPTION = 'OpenAssist Computer Use checkpoint'

/**
 * Take a restore point.
 *
 * Windows throttles checkpoints to one per 24 hours by default; when throttled,
 * `Checkpoint-Computer` prints an error and creates nothing. That is detected
 * and reported rather than swallowed, because a caller that thinks it is
 * protected when it is not will take a risk it should not.
 *
 * `-RestorePointType MODIFY_SETTINGS` is used rather than the default
 * APPLICATION_INSTALL: the engine's system changes are mostly configuration
 * edits, and the type affects how Windows presents the point during a restore.
 */
export async function createRestorePoint(
  vector: ExecVector = defaultExecVector,
  description: string = DESCRIPTION
): Promise<RestorePoint> {
  const capability = await restoreCapability(vector)
  if (!capability.available) {
    return {
      ok: false,
      sequenceNumber: null,
      description,
      createdAt: null,
      error: capability.reason
    }
  }

  // Single-quoted safely: the description is validated first, since it is
  // interpolated into a PowerShell command line and a stray quote would end the
  // string literal early.
  const safeDescription = description.replace(/[^A-Za-z0-9 _.-]/g, '').slice(0, 100) || DESCRIPTION
  const script = [
    `$ErrorActionPreference = 'Stop'`,
    `Checkpoint-Computer -Description '${safeDescription}' -RestorePointType 'MODIFY_SETTINGS'`,
    `$latest = Get-ComputerRestorePoint | Select-Object -Last 1`,
    `if ($latest -eq $null) { @{ ok = $false; reason = 'no restore point after the call' } | ConvertTo-Json -Compress }`,
    `else { @{ ok = $true; seq = $latest.SequenceNumber; created = $latest.CreationTime } | ConvertTo-Json -Compress }`
  ].join('; ')

  const outcome = await runPowerShell(vector, script, 60_000)

  // Parse whatever came back, even on a non-zero exit: Checkpoint-Computer can
  // report success in the JSON while the shell reports a throttle warning.
  // The type is written out rather than `as typeof parsed`: at this point TS has
  // narrowed `parsed` to its `null` initialiser, so `typeof parsed` would cast
  // the JSON to `null` and every later property read would be an error.
  interface CheckpointResult {
    readonly ok?: unknown
    readonly seq?: unknown
    readonly created?: unknown
    readonly reason?: unknown
  }
  let parsed: CheckpointResult | null = null
  const jsonLine = outcome.stdout.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('{')).at(-1)
  if (jsonLine !== undefined) {
    try {
      parsed = JSON.parse(jsonLine) as CheckpointResult
    } catch {
      parsed = null
    }
  }

  if (parsed?.ok === true) {
    const seq = typeof parsed.seq === 'number' ? parsed.seq : null
    const created = typeof parsed.created === 'string' ? Date.parse(parsed.created) : NaN
    return {
      ok: true,
      sequenceNumber: seq,
      description: safeDescription,
      createdAt: Number.isFinite(created) ? created : Date.now(),
      error: null
    }
  }

  const reason = typeof parsed?.reason === 'string'
    ? parsed.reason
    : outcome.stderr.trim().split('\n').at(-1) ?? 'unknown failure'

  // The 24-hour throttle is the most common failure and is worth naming, since
  // the correct response is "wait or lower the interval", not "retry now".
  const throttled = /frequency|once every|1440/i.test(outcome.stderr)
  return {
    ok: false,
    sequenceNumber: null,
    description: safeDescription,
    createdAt: null,
    error: throttled
      ? 'Windows allows one restore point per 24 hours by default and one was already taken today. Proceeding without a fresh checkpoint.'
      : `Restore point was not created: ${reason.slice(0, 300)}`
  }
}

/**
 * A record of whether a risky action was preceded by a checkpoint.
 *
 * Kept as data rather than a boolean so the audit entry can state what actually
 * happened: taken, refused, or impossible. "We could not" and "we forgot" look
 * identical in a boolean and are completely different findings.
 */
export interface RestoreRecord {
  readonly required: boolean
  readonly attempted: boolean
  readonly ok: boolean
  readonly detail: string
}

export async function checkpointFor(
  risk: string,
  vector: ExecVector = defaultExecVector
): Promise<RestoreRecord> {
  if (!requiresRestorePoint(risk)) {
    return { required: false, attempted: false, ok: true, detail: `risk "${risk}" does not require a restore point` }
  }
  const point = await createRestorePoint(vector)
  return {
    required: true,
    attempted: true,
    ok: point.ok,
    detail: point.ok
      ? `restore point ${point.sequenceNumber ?? '?'} created`
      : point.error ?? 'restore point not created'
  }
}

/**
 * What the engine decided about a command it is about to run.
 *
 * Returned as data rather than a boolean because the caller has four different
 * things to do — run it, checkpoint first, report honestly that no rollback
 * exists, or refuse — and a boolean cannot carry the reason the audit entry
 * needs.
 */
export interface CommandRiskVerdict {
  readonly risk: 'low' | 'medium' | 'high'
  /** Rule ids that matched, for the audit entry. May be empty when `high`. */
  readonly rules: readonly string[]
  readonly requiresCheckpoint: boolean
  /**
   * True when a restore point would NOT recover the damage.
   *
   * System Restore covers the system, not the user's documents. A recursive
   * delete is therefore ranked ABOVE the checkpoint level, and the caller must
   * not treat a successful checkpoint as sufficient protection for it.
   */
  readonly destructive: boolean
}

/**
 * Assess a command before running it.
 *
 * THE GATE IS THE RISK, NOT THE RULE MATCH, and this function exists to make
 * that unmissable. An earlier version of the orchestrator gated on
 * `systemChangeRules(command).length > 0` directly, which meant a command the
 * classifier itself ranked `high` — `rm -rf /`, which matches no configuration
 * rule because deleting files is not a configuration change — took no
 * checkpoint at all. Asking a narrower question than the decision is how a
 * guard ends up present in the code and unable to fire.
 *
 * Kept here, next to the rules, so the decision is testable without standing up
 * a desktop loop: the defect above lived in the orchestrator and no unit test of
 * the rule table could have caught it.
 */
export function assessCommand(command: string): CommandRiskVerdict {
  const risk = classifyCommandRisk(command)
  const destructive = destructiveCommandRules(command)
  return {
    risk,
    // Both sources, deduplicated and ordered, because the audit entry should say
    // everything that contributed rather than whichever check ran first.
    rules: [...new Set([...systemChangeRules(command), ...destructive])],
    requiresCheckpoint: requiresRestorePoint(risk),
    destructive: destructive.length > 0
  }
}
