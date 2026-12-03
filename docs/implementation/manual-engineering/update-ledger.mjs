import { copyFileSync, constants, readFileSync, writeFileSync } from 'node:fs'
const path = 'D:/NEWAP/docs/implementation/integrated-engineering/requirements.json'
const ledger = JSON.parse(readFileSync(path, 'utf8'))
copyFileSync(path, 'D:/NEWAP/docs/implementation/manual-engineering/requirements-before-manual.json', constants.COPYFILE_EXCL)
ledger.historicalCheckpoint = ledger.checkpoint
ledger.checkpoint = { id: 'manual-engineering-2026-11-11', previous: ledger.historicalCheckpoint.id, execution: 'Direct tools only. No agents/workflows.', record: 'docs/implementation/manual-engineering/CHECKPOINT.md', verification: 'Focused receipts only; no full application, live provider, Android build/deploy/debug or packaged acceptance yet.' }
ledger.baseline = 'Prior tracking-only checkpoint preserved in manual-engineering/requirements-before-manual.json. Source engineering is now underway under the user’s manual-only instruction.'
ledger.constraints[0] = 'Current execution authorizes source implementation and isolated verification; previous tracking-only restriction is historical. No agents or workflows.'
ledger.statusPolicy['IN PROGRESS'] = 'Source changes underway or implemented only in part; listed acceptance remains open until specifically executed.'
const evidence = {
  'M-AI': { kind: 'manual-source-and-focused-tests', citations: ['apps/desktop/src/main/provider-registry-service.ts','apps/desktop/src/main/code-chat-service.ts','apps/desktop/src/main/code-inline-completion-service.ts','packages/providers/src/google-gemini.ts','apps/renderer/src/code/ai-store.ts'], finding: '307 focused tests passed in ai-integration-2.log. Unique staged credentials, transactional reference updates, durable cleanup, revision-fenced discovery and registry broadcasts; general Chat/no implicit brief; strict inline/no verification gate; separate IDE mode preferences. Later metadata/Agent changes have their own receipts; no live provider acceptance.' },
  'M-SETUP': { kind: 'manual-source-and-focused-tests', citations: ['apps/desktop/src/main/project-dependency-state.ts','apps/desktop/src/main/project-setup-service.ts','apps/renderer/src/environment/PendingDependenciesPanel.tsx','apps/renderer/src/code/WorkspaceTrustFlow.tsx'], finding: 'pending-tests-1.log:63 passed including SQLite reopen/defer/interruption. Persistent records and UI wired; UI not visually verified, managed fingerprint reuse, all tiers and contextual retry incomplete.' },
  'M-DOWNLOAD': { kind: 'manual-source-and-focused-tests', citations: ['packages/environment/src/artifact-download.ts','packages/environment/src/artifact-extract-zip.ts','apps/desktop/src/main/provisioning-service.ts'], finding: 'download-after-1.log:28 passed; setup-download-1.log:82 passed. Identity encoding, digest-before-publish, ETag/range validation, vetted redirects, persistent digest cache and SDK-subtree repair/rollback. ZIP hardened later with safety-focused-2.log. TAR and complete disk/fault/platform acceptance remain open.' },
  'M-SAFETY': { kind: 'manual-source-and-focused-tests', citations: ['packages/tools/src/env-tool.ts','apps/desktop/src/main/environment-tool-records.ts','apps/desktop/src/main/android-device.ts','apps/desktop/src/main/packaged-startup.ts'], finding: 'Read-only env_check no longer spawns; Android nonreplacing install/exact package absence; startup preserves URL registration absent/existing. safety-focused-2.log passed. Android guard pass except newly added task fixture fixed in android-task-detection-3.log. Native full acceptance not run.' },
  'M-HISTORY': { kind: 'manual-source-and-focused-tests', citations: ['apps/desktop/src/main/code-agent-service.ts','apps/renderer/src/code/agent-store.ts','apps/renderer/src/code/CodeAgentPanel.tsx','packages/database/src/migrations.ts'], finding: 'agent-history-2.log:90 passed including backup migration, transcript continuation and renderer regressions. Migration37 adds conversation kind; partial transcript/options/usage retained. Full restart GUI and all options synchronization acceptance still pending.' },
  'M-UI': { kind: 'manual-source-unverified-ui', citations: ['apps/renderer/src/primitives/Select.tsx','apps/renderer/src/primitives/select-menu.css','apps/renderer/src/code/CodeContextMenu.tsx','apps/renderer/src/useDialogFocus.ts'], finding: 'Clear/search highlights/descriptions/badges/loading/error, shared context menu, topmost dialog keyboard ownership implemented. Browser fixture loads but initial observation/action calls timed out; no visual/interaction pass claimed. Full typecheck8 passed.' },
  'M-ANDROID': { kind: 'official-docs-and-source', citations: ['apps/desktop/src/main/android-gradle.ts','apps/desktop/src/main/code-task-service.ts'], finding: 'Official AGP8.5 docs: max API34, Gradle8.7 minimum, JDK17, Build Tools34.0.0. Gradle8.9 supports Java21. Original target API35 requires reviewed AGP compatibility repair, not silent overwrite. Task discovery fixed and focused regression passed; no target build/device/debug acceptance.' }
}
Object.assign(ledger.evidence, evidence)
const assignments = {
  'M-AI': ['AI02','AI04','AI05','AI06','AI07','AI09','AI10','AI12','AI14','AI16'],
  'M-SETUP': ['DP01','DP03','DP04','DU01','DU02','DU03','DU04'],
  'M-DOWNLOAD': ['EN09','EN10','EN11','EN12','EN13','EN14','EN15'],
  'M-SAFETY': ['AG02','EN16','OP07','QA14'],
  'M-HISTORY': ['AI15'],
  'M-ANDROID': ['AN02','AN03','AN04'],
  'M-UI': ['UI01','UI02','UI03','UI04']
}
for (const [id, requirements] of Object.entries(assignments)) for (const requirement of requirements) {
  const row = ledger.requirements.find(row => row.id === requirement)
  if (!row) continue
  if (row.status !== 'VERIFIED') row.status = 'IN PROGRESS'
  row.evidence = [...new Set([...row.evidence, id])]
  row.manualCheckpoint = 'See evidence and manual-engineering/CHECKPOINT.md for exact implemented subset and remaining acceptance. No blanket completion.'
}
ledger.manualStatusCounts = ledger.requirements.reduce((counts, row) => (counts[row.status] = (counts[row.status] ?? 0) + 1, counts), {})
writeFileSync(path, JSON.stringify(ledger, null, 2) + '\n')
console.log(JSON.stringify({ requirements: ledger.requirements.length, statusCounts: ledger.manualStatusCounts }))
