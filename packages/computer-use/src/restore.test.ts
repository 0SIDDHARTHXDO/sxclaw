/**
 * Command-risk classification tests.
 *
 * WHY THIS FILE EXISTS AS A TABLE. The rule set in `restore.ts` decides whether
 * the engine takes a restore point before touching the machine, and its failure
 * mode is silent in exactly one direction: a command that changes a driver or
 * installs a package but matches no rule takes NO checkpoint, and nothing about
 * the run looks different afterwards. There is no error, no refusal, no gap in
 * the audit chain — just a system change with no rollback.
 *
 * The table below was measured against the implementation, not written from
 * memory. It caught seven genuine misses — `msiexec`, `python -m pip install`,
 * `pipx`, `dotnet tool install`, `winget upgrade`, `setx`, `make install` — and
 * four false positives that would have trained the user to dismiss checkpoints:
 * a build command's `install` subcommand, a commit message containing the word
 * "install", a file named `install-module`, and `npm ci --global-thing`.
 *
 * THE DEAD-BRANCH TRAP. `systemChangeRules` returning a non-empty list proves
 * only that SOME branch matched. A rule whose branch is unreachable — because a
 * trailing `\b` was written after punctuation, which has now happened three
 * times in this codebase — passes any test that does not name that branch
 * specifically. So the destructive cases below assert the RULE ID, not merely
 * that a rule fired.
 */

import { describe, expect, it } from 'vitest'
import type { ExecVector } from './adapters-real'
import {
  assessCommand,
  checkpointFor,
  createRestorePoint,
  restoreCapability,
  classifyCommandRisk,
  destructiveCommandRules,
  requiresRestorePoint,
  systemChangeRules
} from './restore'

/** Commands that change machine configuration, with the rule each must hit. */
const SYSTEM_CHANGES: readonly (readonly [string, string])[] = [
  ['npm install', 'package-install'],
  ['npm install -g typescript', 'package-install'],
  ['npm i --global pnpm', 'global-package'],
  ['pnpm add lodash', 'package-install'],
  ['pip install requests', 'package-install'],
  ['pipx install black', 'package-install'],
  ['cargo add serde', 'package-install'],
  ['dotnet add package Newtonsoft.Json', 'package-install'],
  ['winget install Microsoft.PowerShell', 'package-install'],
  ['choco install git', 'package-install'],
  ['scoop install nodejs', 'package-install'],
  ['gem install bundler', 'package-install'],
  ['apt-get install -y curl', 'package-install'],
  ['brew install jq', 'package-install'],
  ['npm uninstall left-pad', 'package-remove'],
  // The launcher forms. These were ALL missed by an earlier version that
  // required the manager name to be the first token.
  ['python -m pip install -r requirements.txt', 'package-install'],
  ['py -3 -m pip install requests', 'package-install'],
  ['sudo apt install nano', 'package-install'],
  ['msiexec /i setup.msi /quiet', 'msi-install'],
  ['C:\\Windows\\System32\\msiexec.exe /i x.msi /quiet', 'msi-install'],
  ['dotnet tool install -g dotnet-ef', 'dotnet-subcommand'],
  ['dotnet workload install maui', 'dotnet-subcommand'],
  ['go get github.com/foo/bar', 'go-fetch'],
  ['go install github.com/foo/bar@latest', 'go-fetch'],
  ['Install-Module PSReadLine -Force', 'windows-feature'],
  ['Enable-WindowsOptionalFeature -Online -FeatureName X', 'windows-feature'],
  ['make install', 'build-install'],
  ['mvn install', 'build-install'],
  ['winget upgrade --all', 'package-install'],
  ['reg add HKLM\\Software\\Foo /v Bar /d 1', 'registry-write'],
  ['New-ItemProperty -Path HKLM:\\X -Name Y -Value 1', 'registry-write'],
  ['setx PATH "%PATH%;C:\\x"', 'env-change'],
  ['sc.exe config Spooler start= disabled', 'service-change'],
  ['Set-Service -Name Spooler -StartupType Disabled', 'service-change'],
  ['net stop Spooler', 'service-change'],
  ['netsh advfirewall firewall add rule name=allow dir=in action=allow', 'firewall-change'],
  ['pnputil /add-driver x.inf /install', 'driver-change'],
  ['powercfg /setactive SCHEME', 'power-scheme'],
  ['bcdedit /set testsigning on', 'startup-change'],
  ['schtasks /create /tn X /tr y.exe /sc daily', 'startup-change'],
  ['diskpart /s script.txt', 'disk-change']
]

/** Running these changes nothing, and a checkpoint would be pure noise. */
const HARMLESS: readonly string[] = [
  'npm ci',
  'npm run build',
  'npm test',
  'npm update',
  'npm outdated',
  'npm audit fix --force',
  'npm run install-thing',
  'npm exec install',
  'npm init -y',
  // FALSE POSITIVES FOUND BY MEASUREMENT. Each of these was flagged by an
  // earlier version of the rule table, and each would have prompted a restore
  // point before doing nothing at all.
  'npm ci --global-thing',
  'install-module',
  'make build',
  'mvn package',
  'gradle assemble',
  'cargo build --release',
  'docker build -t x .',
  'docker run --rm alpine echo hi',
  'ansible-playbook site.yml',
  'node scripts/build.mjs',
  'npx vitest run',
  'tsc --noEmit',
  'git status',
  'git config --global user.name x',
  'git clean -fdx',
  // Prose that happens to contain a verb. The rule must anchor on the COMMAND,
  // never on free text, or a commit message takes a checkpoint.
  'git commit -m "install the thing"',
  'git commit -m "fix the install path"',
  'git log --grep=install',
  'find . -name "install.sh"',
  'echo "run npm install"',
  // Read-only queries against the same subsystems the rules watch. `reg query`
  // is not `reg add`, and `sc query` is not `sc config`.
  'reg query HKLM\\Software',
  'sc query Spooler',
  'dir',
  'Get-Process',
  'node --version',
  'npm ls',
  'chmod +x build.sh'
]

describe('system-change detection', () => {
  it.each(SYSTEM_CHANGES)('flags %s as %s', (command, rule) => {
    const hits = systemChangeRules(command)
    expect(hits, `no rule matched ${command}`).toContain(rule)
    expect(requiresRestorePoint(classifyCommandRisk(command)), `${command} would not checkpoint`).toBe(true)
  })

  it.each(HARMLESS)('does not flag %s', (command) => {
    expect(systemChangeRules(command), `${command} was wrongly flagged`).toEqual([])
    expect(requiresRestorePoint(classifyCommandRisk(command))).toBe(false)
  })

  it('reports every matching rule, not just the first', () => {
    // `npm i --global pnpm` is both an install and a global write. Reporting one
    // would hide half of why a checkpoint was taken.
    const hits = systemChangeRules('npm i --global pnpm')
    expect(hits).toContain('package-install')
    expect(hits).toContain('global-package')
  })

  it('anchors on a command segment, not on the whole string', () => {
    // A chain's risk is the risk of its worst member, wherever it sits.
    expect(systemChangeRules('npm run build && winget install X')).toContain('package-install')
    expect(systemChangeRules('echo hi; reg add HKLM\\X /v Y /d 1')).toContain('registry-write')
  })
})

describe('destructive commands are ranked above a checkpoint', () => {
  // The rule ids are named explicitly. Asserting only "some rule fired" is what
  // let the dead `format c:` branch survive: `rm -rf /` matched fine, so the
  // rule looked alive while one of its alternatives could never be reached.
  const DESTRUCTIVE: readonly (readonly [string, string])[] = [
    ['rm -rf /', 'recursive-delete'],
    ['rm -rf /dir && format c:', 'recursive-delete'],
    ['del /s /q C:\\temp', 'recursive-delete'],
    ['Remove-Item -Recurse -Force C:\\temp\\x', 'recursive-delete'],
    ['Remove-Item -Path C:\\temp -Recurse -Force', 'recursive-delete'],
    ['format c: /y', 'volume-format'],
    // Fail closed: the script's contents are invisible in the command text, so
    // `diskpart /s erase.txt` and `diskpart /s list.txt` are identical strings.
    ['diskpart /s script.txt', 'disk-wipe']
  ]

  it.each(DESTRUCTIVE)('classifies %s as high', (command, family) => {
    expect(classifyCommandRisk(command)).toBe('high')
    expect(destructiveCommandRules(command)).toContain(family)
  })

  it('names every family a command belongs to', () => {
    // A chain that deletes a tree AND formats a volume is both.
    const families = destructiveCommandRules('rm -rf /dir && format c:')
    expect(families).toContain('recursive-delete')
    expect(families).toContain('volume-format')
  })

  it('ranks a destructive segment even when the command starts read-only', () => {
    // The defect this pins: the old classifier tested a read-only HEAD first
    // and returned `low`, so `dir && format c:` was called harmless on the
    // strength of its first token while its second erased a disk.
    expect(classifyCommandRisk('dir && format c:')).toBe('high')
    expect(classifyCommandRisk('git status && rm -rf /')).toBe('high')
  })

  it('does not call a read-only chain destructive', () => {
    expect(classifyCommandRisk('npm ci && dir')).toBe('low')
    expect(destructiveCommandRules('git log --oneline')).toEqual([])
  })

  it('requires a checkpoint for both medium and high risk', () => {
    // §47 says MEDIUM-and-above. `low` is excluded on purpose, and `high` must
    // not be excluded by accident — that would invert the ranking.
    expect(requiresRestorePoint('medium')).toBe(true)
    expect(requiresRestorePoint('high')).toBe(true)
    expect(requiresRestorePoint('low')).toBe(false)
  })
})

/**
 * The orchestrator's own gate.
 *
 * These tests exist because the defect they pin did NOT live in the rule table.
 * The orchestrator gated on `systemChangeRules(command).length > 0`, so
 * `rm -rf /` — classified `high` by the very classifier the same line called —
 * matched no rule and took no checkpoint. Every rule test still passed, because
 * every rule worked. The bug was in the CALLER, and only a test of the caller's
 * decision could see it.
 */
describe('assessCommand — the checkpoint gate', () => {
  it('checkpoints a destructive command that matches no configuration rule', () => {
    const verdict = assessCommand('rm -rf /')
    expect(verdict.risk).toBe('high')
    expect(verdict.requiresCheckpoint).toBe(true)
    expect(verdict.destructive).toBe(true)
    // The regression, stated directly: no configuration rule matches, and the
    // command must still be checkpointed.
    expect(systemChangeRules('rm -rf /')).toEqual([])
  })

  it('names the destructive family so the audit entry says why', () => {
    // `rules` may be empty for a destructive command, which is exactly why the
    // orchestrator falls back to the word "destructive" in the note it shows
    // the model — an audit entry reading "checkpoint taken for: []" would be
    // useless to the person reviewing it.
    expect(assessCommand('format c: /y').rules).toContain('volume-format')
    expect(assessCommand('npm install -g x').rules).toContain('global-package')
  })

  it('merges configuration and destructive rules without duplicating', () => {
    const verdict = assessCommand('diskpart /s script.txt')
    expect(new Set(verdict.rules).size).toBe(verdict.rules.length)
  })

  it('does not checkpoint a harmless command', () => {
    for (const command of ['npm test', 'git status', 'tsc --noEmit', 'npm run build']) {
      const verdict = assessCommand(command)
      expect(verdict.requiresCheckpoint, `${command} would take a checkpoint`).toBe(false)
      expect(verdict.destructive).toBe(false)
    }
  })

  it('marks a recursive delete destructive so a checkpoint is not oversold', () => {
    // A restore point does NOT bring back deleted files. The caller needs to
    // know that a successful checkpoint is not sufficient protection here, or
    // it will report a safety property it does not have.
    const verdict = assessCommand('Remove-Item -Recurse -Force C:\\work')
    expect(verdict.destructive).toBe(true)
    expect(verdict.requiresCheckpoint).toBe(true)
  })
})

/**
 * The checkpoint itself, driven through an injected exec vector.
 *
 * These run the REAL probe and checkpoint logic against a fake PowerShell, so
 * the failure paths that matter are exercised without touching the machine's
 * System Restore. The interesting cases are all negative: a machine that cannot
 * report its state must not be reported as protected.
 */
describe('checkpointing', () => {
  /** A fake PowerShell that answers the probe and the checkpoint script. */
  const fakePowerShell = (probe: Record<string, unknown>, checkpoint: string = '') => {
    const calls: { command: string; args: readonly string[] }[] = []
    const vector: ExecVector = async (command, args) => {
      calls.push({ command, args })
      const script = args.join(' ')
      if (script.includes('Win32_ShadowStorage')) {
        return { code: 0, stdout: JSON.stringify(probe), stderr: '' }
      }
      return { code: 0, stdout: checkpoint, stderr: '' }
    }
    return { vector, calls }
  }

  it('does not checkpoint a low-risk command', async () => {
    const { vector, calls } = fakePowerShell({})
    const record = await checkpointFor('low', vector)
    expect(record.required).toBe(false)
    // The strongest assertion available: the probe was never even run, so a
    // harmless command cannot cost a PowerShell launch, let alone a checkpoint.
    expect(calls).toEqual([])
  })

  it('runs the probe before creating a point', async () => {
    const { vector, calls } = fakePowerShell({ points: 0, shadow: 0 })
    await checkpointFor('medium', vector)
    expect(calls.length).toBeGreaterThan(0)
    expect(calls[0]!.args.join(' ')).toContain('Win32_ShadowStorage')
  })

  it('reports failure rather than claiming protection when the facility is off', async () => {
    const { vector } = fakePowerShell({ disabled: true, points: 0, shadow: 0 })
    const record = await checkpointFor('medium', vector)
    expect(record.required).toBe(true)
    expect(record.attempted).toBe(true)
    expect(record.ok).toBe(false)
    expect(record.detail).toContain('switched off')
  })

  it('fails closed when the state query is denied', async () => {
    // The bug this pins was in this module's first version: `DisableSR` absent
    // was read as "enabled", and the engine claimed protection on a machine
    // where `Get-ComputerRestorePoint` threw Access denied. Absence of evidence
    // is not evidence of protection.
    const { vector } = fakePowerShell({ disabled: null, freeBytes: 500_000_000_000, points: null, shadow: null })
    const capability = await restoreCapability(vector)
    expect(capability.available).toBe(false)
    expect(capability.reason).toContain('could not be read')
  })

  it('names the 24-hour throttle instead of a generic failure', async () => {
    // The correct response to a throttle is "wait", not "retry", and the model
    // can only say that if the reason survives into the record.
    const vector: ExecVector = async (_command, args) => {
      const script = args.join(' ')
      if (script.includes('Win32_ShadowStorage')) return { code: 0, stdout: '{"points":3}', stderr: '' }
      return { code: 1, stdout: '', stderr: 'A restore point cannot be created because the frequency exceeds once every 1440 minutes.' }
    }
    const record = await checkpointFor('high', vector)
    expect(record.ok).toBe(false)
    expect(record.detail).toContain('24 hours')
  })

  it('reports success from the JSON even when the shell exit code is non-zero', async () => {
    // Checkpoint-Computer can print a throttle WARNING to stderr while creating
    // the point successfully. Trusting the exit code alone would discard a real
    // checkpoint and tell the user their change has no rollback.
    const vector: ExecVector = async (_command, args) => {
      const script = args.join(' ')
      if (script.includes('Win32_ShadowStorage')) return { code: 0, stdout: '{"points":3}', stderr: '' }
      return { code: 1, stdout: '{"ok":true,"seq":42,"created":"2026-01-01T00:00:00Z"}', stderr: 'warning' }
    }
    const record = await checkpointFor('medium', vector)
    expect(record.ok).toBe(true)
    expect(record.detail).toContain('42')
  })

  it('sanitises the description before interpolating it into the command', async () => {
    // The description reaches PowerShell inside a single-quoted literal, and a
    // quote in it would end the string early and let what follows run as code.
    //
    // The property that matters is not that the ATTACK WORDS disappear — they
    // survive as inert text — but that the characters which break out of the
    // literal are gone. Asserting on the words would pass for the wrong reason
    // and would fail the day the sanitiser got stricter.
    const seen: string[] = []
    const vector: ExecVector = async (_command, args) => {
      const script = args.join(' ')
      seen.push(script)
      if (script.includes('Win32_ShadowStorage')) return { code: 0, stdout: '{"points":3}', stderr: '' }
      return { code: 0, stdout: '{"ok":true,"seq":1}', stderr: '' }
    }
    await createRestorePoint(vector, "x'; Remove-Item C:\\ -Recurse; '")
    const checkpointScript = seen.find((script) => script.includes('Checkpoint-Computer')) ?? ''

    // Only the literal that was actually interpolated is judged. Testing the
    // whole script would flag the `$latest` and `;` the script itself writes.
    const description = /-Description '([^']*)'/.exec(checkpointScript)?.[1] ?? ''
    expect(description.length).toBeGreaterThan(0)
    for (const breaker of ["'", '"', ';', '$', '`', '\n']) {
      expect(description, `description kept ${breaker}`).not.toContain(breaker)
    }
    // And nothing outside the literal changed: the tail of the command is byte
    // for byte what the module writes, so the escape attempt moved nothing.
    expect(checkpointScript.endsWith(
      "-RestorePointType 'MODIFY_SETTINGS'; $latest = Get-ComputerRestorePoint | Select-Object -Last 1; " +
      "if ($latest -eq $null) { @{ ok = $false; reason = 'no restore point after the call' } | ConvertTo-Json -Compress }; " +
      'else { @{ ok = $true; seq = $latest.SequenceNumber; created = $latest.CreationTime } | ConvertTo-Json -Compress }'
    )).toBe(true)
  })
})
