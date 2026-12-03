import React from 'react'
import { createRoot } from 'react-dom/client'
import { CodeNewProjectDialog } from '../../apps/renderer/src/code/CodeNewProjectDialog'
import { useCodeStore } from '../../apps/renderer/src/code/code-store'
import { en } from '../../apps/renderer/src/locales/en'
import { hi } from '../../apps/renderer/src/locales/hi'
import '../../apps/renderer/src/styles/tokens.css'
import '../../apps/renderer/src/styles.css'

useCodeStore.setState({ createProject: async () => { throw new Error('Creation service unavailable') } })
createRoot(document.getElementById('root')!).render(<CodeNewProjectDialog text={location.search.includes('hi') ? hi : en} onClose={() => {}} />)
