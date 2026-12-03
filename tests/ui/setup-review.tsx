// Test-only API fixture; production review component and styles, no downloads.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { WorkspaceTrustFlow } from '../../apps/renderer/src/code/WorkspaceTrustFlow'
import { en } from '../../apps/renderer/src/locales/en'
import { hi } from '../../apps/renderer/src/locales/hi'
import type { ProjectSetupPlan } from '../../packages/shared-contracts/src/project-setup'
import '../../apps/renderer/src/styles/tokens.css'
import '../../apps/renderer/src/styles.css'

const path = 'D:/Projects/' + 'long-workspace-name/'.repeat(8) + 'android'
const plan: ProjectSetupPlan = {
  id: '00000000-0000-4000-8000-000000000001', workspacePath: path,
  createdAt: Date.now(), expiresAt: Date.now() + 600000, state: 'review', approvedEntryIds: [],
  notes: ['No automatic downloads or global PATH changes. Only explicitly approved tools will run.'],
  entries: Array.from({ length: 12 }, (_, index) => ({
    id: `tool-${index}`, tool: 'java', language: 'java', label: `JDK development tools ${index + 1}`,
    version: '21', action: 'download', source: 'https://example.com/' + 'publisher-artifact-'.repeat(15) + '.zip',
    destination: path + '/managed/java/bin/javac.exe', checksum: 'a'.repeat(64), sizeBytes: 200000000,
    dependencies: [], licenses: [{ id: 'license', label: 'Publisher licence', url: 'https://example.com/license', requiresAcceptance: true }],
    state: 'planned', bytes: 0, message: 'Tool execution requires your explicit review.',
  })),
}
const calls: unknown[] = []
Object.assign(window, { setupCalls: calls, desktopApi: {
  workspace: { trustGet: async () => ({ ok: true, data: { trust: 'trusted' } }) },
  projectSetup: {
    pending: async () => ({ ok: true, data: { dependencies: [] } }),
    plan: async () => ({ ok: true, data: plan }),
    defer: async (input: unknown) => { calls.push(input); return { ok: true, data: { dependencies: [] } } },
    approve: async (input: unknown) => { calls.push(input); return { ok: true, data: { ...plan, state: 'denied' } } },
  },
} })
// Match the real IDE's transformed/clipped workspace. The modal must escape
// this containing block rather than losing its heading behind the title bar.
function Fixture(): React.JSX.Element {
  const [suspended, setSuspended] = useState(location.search.includes('suspended'))
  return <>
    {suspended && <button onClick={() => setSuspended(false)}>Finish runtime setup</button>}
    <main style={{ transform: 'translateZ(0)', overflow: 'hidden', height: 180, marginTop: 90 }}>
      <WorkspaceTrustFlow text={location.search.includes('hi') ? hi : en} workspacePath={path} suspended={suspended} />
    </main>
  </>
}
createRoot(document.getElementById('root')!).render(<Fixture />)
