import React from 'react'
import { createRoot } from 'react-dom/client'
import { CodeLanding } from '../../apps/renderer/src/code/CodeLanding'
import { useCodeStore } from '../../apps/renderer/src/code/code-store'
import { en } from '../../apps/renderer/src/locales/en'
import { hi } from '../../apps/renderer/src/locales/hi'
import '../../apps/renderer/src/styles/tokens.css'
import '../../apps/renderer/src/styles.css'
let calls = 0
Object.assign(window, { desktopApi: { codefs: {
  pendingCreations: async () => {
    if (location.search.includes('failure') && calls++ === 0) throw new Error('Project recovery service unavailable')
    return { ok: true, data: { creations: location.search.includes('pending') ? [{ id: 'pending-1', projectName: 'Interrupted project', template: 'python', stage: 'failed', error: null }] : [] } }
  },
  resumeCreation: async () => { await new Promise(resolve => setTimeout(resolve, 300)); throw new Error('Resume service unavailable') },
  forgetCreation: async () => { throw new Error('Forget service unavailable') }
} } })
useCodeStore.setState({ recents: [{ id: 'example', name: 'Customer dashboard with a long project name', rootPath: 'D:/Work/Projects/customer-dashboard/frontend', lastOpenedAt: Date.now(), missing: false }], pinnedRecentIds: [] })
createRoot(document.getElementById('root')!).render(<div style={{ height: '100vh', display: 'flex' }}><CodeLanding text={location.search.includes('hi') ? hi : en} /></div>)
