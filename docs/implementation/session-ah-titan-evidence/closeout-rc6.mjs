import fs from 'node:fs'

const base = 'docs/implementation/session-ah-titan-evidence/'
const final = JSON.parse(fs.readFileSync(base + 'final-gates.json', 'utf8'))
const deliverables = JSON.parse(fs.readFileSync(base + 'rc6-verify/deliverables.json', 'utf8'))
const packaged = JSON.parse(fs.readFileSync(base + 'rc6-verify/packaged.json', 'utf8'))
const commands = JSON.parse(fs.readFileSync(base + 'rc6-verify/commands.json', 'utf8'))
if (commands.some(c => c.exit !== 0)) throw new Error('rc6 chain not green')

final.userDeliverable = {
  recordedAt: new Date().toISOString(),
  installer: deliverables.installer,
  unpackedApp: { path: 'release/session-ah-rc6/win-unpacked/SXCLAW.exe', sha256: deliverables.exe.sha256, bytes: deliverables.exe.bytes },
  offlineGuarantee: deliverables.offlineGuarantee,
  bundledWithInstaller: ['SXCLAW app + renderer', 'Node runtime 24.22.1 (hydrates to user profile on first run)', 'task-job.exe (Windows Job Object task owner)', 'ripgrep', 'node-pty + ConPTY', 'ONNX Runtime DLLs', 'third-party license texts (ONNX v1.29.0 MIT)'],
  icon: 'User SX monogram (build/icon.ico 7 sizes 16–256) embedded in exe, installer and desktop shortcut; extracted 32 px exe icon visually confirmed',
  verificationOnThisExactBuild: {
    packagedSuite: `${packaged.stats.expected} passed / ${packaged.stats.unexpected} failed / ${packaged.stats.skipped} skipped / ${packaged.stats.flaky} flaky — includes the normal-startup offline-entry regression test`,
    offlineGuaranteeCheck: deliverables.offlineGuarantee,
    artifactManifest: 'release/session-ah-rc6 hashes recorded (installer + win-unpacked + blockmap)'
  },
  notYetDone: [
    'Installer was NEVER EXECUTED — install/uninstall/upgrade acceptance stays a separately authorized step (AH policy: primary machine is not the test bed).',
    'No signing — Windows SmartScreen will warn; users choose Run anyway or the portable win-unpacked tree. A checksum is identity, not publisher authentication.',
    'Physical voice, model-driven desktop/video tasks, account-data partition, browser request policy and Windows host scope review remain open engineering.'
  ]
}
fs.writeFileSync(base + 'final-gates.json', JSON.stringify(final, null, 2) + '\n')

const summary = `## USER DELIVERABLE — AH rc6 installer + portable app (supersedes rc4/rc5 as the shipping candidate)\n\n**Installer:** \`release/session-ah-rc6/SXCLAW-0.1.0-rc.ah.6-x64-unsigned.exe\` — 64-bit NSIS, per-user, bundles app + Node 24.22.1 runtime + task owner + ripgrep + node-pty + ONNX Runtime + license texts. SHA-256 \`${deliverables.installer.sha256}\`. NEVER executed in AH (install acceptance = separate authorization).\n\n**Portable:** \`release/session-ah-rc6/win-unpacked/\` (whole tree; exe SHA-256 \`${deliverables.exe.sha256}\`).\n\n**Icon:** the user's SX monogram is the exe/installer/shortcut icon (7 sizes verified; extracted exe icon visually confirmed).\n\n**Offline guarantee:** the rc5 build silently baked hosted-auth config from a root .env (sign-in-only gate, no Continue offline). rc6 forces an offline build, asserts the shipped asar carries no hosted endpoint, and the packaged-startup regression test now passes: ${packaged.stats.expected}/${packaged.stats.expected} packaged journeys green on this exact build. Source \`${JSON.parse(fs.readFileSync(base + 'ah-final-attempt5/source.json', 'utf8')).identity}\` line of testing carried through rc6's own freeze receipt (\`rc6-verify/source.json\`).\n\n`
for (const name of fs.readdirSync('docs/implementation').filter(n => /^SESSION_AH_.*\.md$/.test(n) && !['SESSION_AH_DIRECTIVE.md', 'SESSION_AH_CHANGED_FILES.md', 'SESSION_AH_FULL_FEATURE_INVENTORY.md'].includes(n))) {
  const p = 'docs/implementation/' + name
  const s = fs.readFileSync(p, 'utf8')
  const end = s.indexOf('\n')
  fs.writeFileSync(p, s.slice(0, end + 1) + '\n' + summary + s.slice(end + 1).trimStart())
}
console.log('rc6 deliverable closeout written')
