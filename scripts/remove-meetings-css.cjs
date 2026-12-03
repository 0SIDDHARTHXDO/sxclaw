// One-shot removal of meetings CSS from styles.css and premium.css.
const fs = require('fs')
const editsFor = (path, edits) => {
  let s = fs.readFileSync(path, 'utf8')
  for (const [from, to] of edits) {
    if (!s.includes(from)) { console.error(`MISSING in ${path}: ` + JSON.stringify(from.slice(0, 90))); process.exit(1) }
    s = s.replace(from, to)
  }
  fs.writeFileSync(path, s)
}

editsFor('apps/renderer/src/styles.css', [
  // stage entry comment
  ['   (agent <-> meetings <-> code) — the top of the navigation family whose smaller',
    '   (agent <-> code) — the top of the navigation family whose smaller'],
  ['   (.chat-pane / .meetings-workspace / .code-root) carry id="stage-main" and each',
    '   (.chat-pane / .code-root) carry id="stage-main" and each'],
  // forced-colors group
  ['  .chat-search-bar:focus-within,\n  .notes-search:focus-within,\n  .panel-search:focus-within,',
    '  .chat-search-bar:focus-within,\n  .panel-search:focus-within,'],
  // grid-row group
  ['.app-shell > .icon-rail, .app-shell > .computers-sidebar, .app-shell > .meetings-workspace,\n.app-shell > .code-root, .app-shell > .right-panel { grid-row: 2; }',
    '.app-shell > .icon-rail, .app-shell > .computers-sidebar,\n.app-shell > .code-root, .app-shell > .right-panel { grid-row: 2; }'],
  // grid-column
  ['.app-shell > .meetings-workspace, .app-shell > .code-root { grid-column: 3; }',
    '.app-shell > .code-root { grid-column: 3; }'],
  // shared input selector
  ['.account-popover input, .settings-field input, .settings-field select, .reset-row input, .meeting-editor input, .meeting-editor textarea, .prompt-field input',
    '.account-popover input, .settings-field input, .settings-field select, .reset-row input, .prompt-field input'],
  // note-card + meeting editor/dictate block
  [`.note-card { width: 100%; display: flex; flex-direction: column; gap: 4px; margin-top: 8px; padding: 10px; border: 1px solid var(--border); border-radius: 10px; text-align: left; background: transparent; color: inherit; cursor: pointer; }
.note-card[data-active="true"] { border-color: color-mix(in srgb, var(--user) 32%, transparent); background: var(--accent-soft); }
.meeting-editor { width: min(720px, 100%); display: grid; gap: 12px; padding: 24px; text-align: left; }
.meeting-editor header { display: flex; gap: 8px; }
.meeting-editor label { display: grid; gap: 6px; color: var(--muted); font-size: 11px; }
.meeting-dictate-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.meeting-dictate { display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border: 1px solid var(--border); border-radius: 8px; background: transparent; color: var(--muted); font-size: 10.5px; font-weight: 600; cursor: pointer; transition: color .12s var(--ease), border-color .12s var(--ease), background .12s var(--ease); }
.meeting-dictate:hover:not(:disabled) { color: var(--text); border-color: var(--accent); }
.meeting-dictate:disabled { opacity: .45; cursor: not-allowed; }
.meeting-dictate[data-active="true"] { color: var(--danger); border-color: var(--danger); background: color-mix(in srgb, var(--danger) 13%, transparent); }
.meeting-dictate-error { color: var(--danger-text); font-size: 10px; }
.meeting-dictate-hint { color: var(--muted); font-size: 10px; }
.meeting-editor-footer { display: flex; gap: 8px; flex-wrap: wrap; }
`, ''],
  // header buttons + meeting actions
  ['.header-buttons, .meeting-actions { display: flex; gap: 8px; }', '.header-buttons { display: flex; gap: 8px; }'],
  // meetings layout block
  [`.meetings-workspace { padding-bottom: 0; }
.meetings-layout { display: grid; grid-template-columns: 240px 1fr; height: calc(100vh - 130px); margin: 0 -34px; border-top: 1px solid var(--border); }
.notes-list { padding: 15px; border-right: 1px solid var(--border); background: var(--sidebar); }
.notes-search, .panel-search { display: flex; align-items: center; gap: 7px; height: 34px; padding: 0 9px; border: 1px solid var(--border); border-radius: 8px; color: var(--muted); background: var(--bg); }
.notes-search:focus-within, .panel-search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.notes-search input, .panel-search input { min-width: 0; width: 100%; border: 0; outline: 0; color: var(--text); background: transparent; font-size: 9px; }
.notes-empty, .meeting-canvas, .schedule-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.notes-empty { min-height: 280px; color: var(--muted); }
.notes-empty strong { margin-top: 10px; font-size: 10px; }.notes-empty p { max-width: 170px; font-size: 10.5px; line-height: 1.5; }
.meeting-canvas { padding: 40px; }
.recording-orb { width: 64px; height: 64px; display: grid; place-items: center; margin-bottom: 20px; border-radius: var(--r-overlay); color: var(--accent); background: var(--bg-raised); border: 1px solid var(--border); }
.meeting-canvas > small { color: var(--accent); font-size: 10.5px; font-weight: 600; letter-spacing: .15em; }
.meeting-canvas h2 { max-width: 460px; margin: 9px 0 8px; font-size: 24px; letter-spacing: -.03em; }
.meeting-canvas > p { max-width: 520px; margin: 0; color: var(--muted); font-size: 10px; line-height: 1.6; }
.meeting-actions { margin-top: 22px; }
`, `.panel-search { display: flex; align-items: center; gap: 7px; height: 34px; padding: 0 9px; border: 1px solid var(--border); border-radius: 8px; color: var(--muted); background: var(--bg); }
.panel-search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.panel-search input { min-width: 0; width: 100%; border: 0; outline: 0; color: var(--text); background: transparent; font-size: 9px; }
.schedule-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
`],
  // inline-error comment
  ['   skills, adapters, schedules, memory, meetings, debug, code, profile, tutorial),',
    '   skills, adapters, schedules, memory, debug, code, profile, tutorial),'],
  // data-section grid
  ['.app-shell[data-section="agent"],\n.app-shell[data-section="computer"],\n.app-shell[data-section="meetings"],\n.app-shell[data-section="code"] { --nav-col: 0px; }',
    '.app-shell[data-section="agent"],\n.app-shell[data-section="computer"],\n.app-shell[data-section="code"] { --nav-col: 0px; }']
])

editsFor('apps/renderer/src/styles/premium.css', [
  ['.app-shell > .chat-pane,\n.app-shell > .meetings-workspace,\n.app-shell > .code-root,',
    '.app-shell > .chat-pane,\n.app-shell > .code-root,']
])

console.log('meetings CSS removed')
