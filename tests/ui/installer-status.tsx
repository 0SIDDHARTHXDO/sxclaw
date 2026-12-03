import React from 'react'
import { createRoot } from 'react-dom/client'
import { InstallProgressPopup } from '../../apps/renderer/src/InstallProgressPopup'
import { en } from '../../apps/renderer/src/locales/en'
import '../../apps/renderer/src/styles/tokens.css'
import '../../apps/renderer/src/styles.css'

let calls = 0
Object.assign(window, {
  installerTest: { calls: () => calls, settle: () => {} },
  desktopApi: { env: { installJobs: () => {
    calls++
    return new Promise(resolve => {
      Object.assign((window as any).installerTest, { settle: () => resolve({ ok: false, error: { message: 'Status service unavailable' } }) })
    })
  } } },
})
createRoot(document.getElementById('root')!).render(<InstallProgressPopup text={en} onClose={() => {}} />)
