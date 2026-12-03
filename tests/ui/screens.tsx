// Test-only host: mounts production components, records callbacks without invoking desktop APIs.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { FilesScreen } from '../../apps/renderer/src/files/FilesScreen'
import { ContextScreen } from '../../apps/renderer/src/files/ContextScreen'
import { SkillsScreen } from '../../apps/renderer/src/skills/SkillsScreen'
import type { Skill } from '../../apps/renderer/src/skills/skillsModel'
import { ErrorAnatomy } from '../../apps/renderer/src/errors/ErrorAnatomy'
import { renderMarkdown, type CodeLabels } from '../../apps/renderer/src/components/MessageMarkdown'
import { ToolCallCard } from '../../apps/renderer/src/components/ToolCallCard'
import { SpineGlyph } from '../../apps/renderer/src/components/SpineGlyph'
import { buildActionLabel, buildErrorChrome } from '../../apps/renderer/src/errors/errorStrings'
import { en } from '../../apps/renderer/src/locales/en'
import type { SxError } from '@openassist/shared-contracts'
import '../../apps/renderer/src/primitives/primitives.css'
import '../../apps/renderer/src/styles.css'

const now = 1_700_000_000_000
const events: unknown[] = []
Object.assign(window, { screenEvents: events })
const record = (kind: string, value: unknown) => { events.push({ kind, value }) }
const ids = (items: { id: string }[]) => items.map((item) => item.id)
const skills: Skill[] = ['Alpha', 'Beta', 'Gamma'].map((name, index) => ({
  id: name, name, className: index === 2 ? 'code' : 'files', version: '1.0.0',
  description: name, slashCommand: name.toLowerCase(), permissions: ['read-files'],
  residency: 'on-device', source: 'built-in', publisher: 'SXCLAW', verified: true,
  installed: true, enabledHere: false, runsLast30Days: 3, lastUsedMs: now - index,
}))
// §31 error-anatomy exemplar: a retryable COMMAND_FAILED (⇒ warning tone) carrying all
// four parts — What, Why, What SXCLAW tried, and three real Next actions — plus a raw
// cause so the expandable, copyable Details renders. Exercises the full card contract.
const demoError: SxError = {
  code: 'COMMAND_FAILED',
  what: 'Command failed',
  why: 'npm run build exited with code 1',
  tried: ['Ran the command once', 'Retried after clearing the cache'],
  next: [{ id: 'view-output' }, { id: 'ask-agent-fix' }, { id: 'rerun' }],
  raw: 'Error: build failed\n  at step 3 (webpack)\nexit code 1'
}
const codeLabels: CodeLabels = { copy: en.copy, copied: en.copied }

/** A real assistant response, rendered by the production markdown renderer. */
const assistantMarkdown = [
  '## Build result',
  '',
  'The project builds. Three files changed and the suite is green.',
  '',
  '- `src/app.ts` — wired the new route',
  '- `src/store.ts` — bounded the queue',
  '- `src/app.test.ts` — added the regression',
  '',
  '```ts',
  'export function retry<T>(run: () => Promise<T>, attempts = 3): Promise<T> {',
  '  return run().catch((error) => (attempts <= 1 ? Promise.reject(error) : retry(run, attempts - 1)))',
  '}',
  '```',
  '',
  '| Check | Result | Time |',
  '| --- | --- | --- |',
  '| typecheck | 0 errors | 41 s |',
  '| unit | 4592 passed | 114 s |',
  '',
  'See [the run log](https://example.com/run) for the full transcript.'
].join('\n')

function ConversationFixture() {
  return (
    <div className="panel-content" style={{ padding: 0 }}>
      <div className="chat-message-list">
        <article className="message-row spine-row" data-role="user">
          <SpineGlyph role="user" status="completed" />
          <div className="message-author"><span>You</span><time className="message-time">10:41</time></div>
          <div className="message-bubble"><p>Add a retry helper and wire it into the queue.</p></div>
        </article>
        <div className="spine-row" data-role="tool">
          <SpineGlyph role="tool" status="completed" />
          <ToolCallCard title="Run tests" detail="npm test" status="completed" category="terminal"
            labels={{ running: en.toolRunning, completed: en.toolDone, failed: en.toolFailed }} />
        </div>
        <article className="message-row spine-row" data-role="assistant">
          <SpineGlyph role="assistant" status="completed" />
          <div className="message-author"><span>Assistant</span><time className="message-time">10:42</time></div>
          <div className="message-bubble">{renderMarkdown(assistantMarkdown, codeLabels)}</div>
        </article>
      </div>
    </div>
  )
}

function Fixture() {
  const screen = new URLSearchParams(location.search).get('screen')
  if (screen === 'conversation') return <ConversationFixture />
  if (screen === 'error') return <ErrorAnatomy error={demoError}
    chrome={buildErrorChrome(en)} actionLabel={buildActionLabel(en)}
    onAction={(action) => record('action', action.id)}
    onDismiss={() => record('dismiss', true)} />
  if (screen === 'skills') return <SkillsScreen skills={skills} nowMs={now}
    workspaceName="Test" workspaces={[]}
    onToggleSkill={(id, next) => record('toggle', { id, next })}
    onInsertCommand={(skill) => record('insert', skill.id)} />
  if (screen === 'context') return <ContextScreen items={['Alpha', 'Beta', 'Gamma'].map((title) => ({
    id: title, title, kind: 'memory', content: 'Editable content', scope: 'workspace',
    enabled: false, proposed: title === 'Alpha', updatedMs: now,
  }))} onSelectItem={(item) => record('open', item.id)}
    onToggleEnabled={(item) => record('toggle', item.id)}
    onAcceptMemory={(item) => record('accept', item.id)} onDismissMemory={(item) => record('dismiss', item.id)}
    onQuickLook={(item) => record('preview', item.id)} onAttachItems={(items) => record('attach', ids(items))}
    onDeleteItems={(items) => record('delete', ids(items))} />
  return <FilesScreen nowMs={now} folders={[{ id: 'folder', name: 'Folder', path: '/fixture',
    access: 'read', index: { status: 'done', fileCount: 3 }, residency: 'on-device', exclusions: [] }]}
    filesByFolder={{ folder: ['Alpha', 'Beta', 'Gamma'].map((name) => ({ id: name, name,
      ext: 'txt', kind: 'document', sizeBytes: 10, modifiedMs: now, usedByCount: 0,
      access: 'read', missing: name === 'Gamma' })) }}
    onOpenFile={(file) => record('open', file.id)} onQuickLook={(file) => record('preview', file.id)}
    onAttachFiles={(files) => record('attach', ids(files))} onExcludeFiles={(files) => record('exclude', ids(files))} />
}
createRoot(document.getElementById('root')!).render(<Fixture />)
