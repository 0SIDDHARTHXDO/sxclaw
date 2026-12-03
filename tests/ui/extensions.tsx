import React from 'react'
import { createRoot } from 'react-dom/client'
import { installedExtensionSchema } from '@openassist/shared-contracts'
import { CodeExtensionsPanel } from '../../apps/renderer/src/code/CodeExtensionsPanel'
import { useExtensionsStore } from '../../apps/renderer/src/code/extensions-store'
import { en } from '../../apps/renderer/src/locales/en'
import { hi } from '../../apps/renderer/src/locales/hi'
import '../../apps/renderer/src/styles/tokens.css'
import '../../apps/renderer/src/styles.css'
const extension = installedExtensionSchema.parse({
  id: 'fixture.developer-tools', version: '1.0.0', source: 'vsix', enabled: true,
  displayName: 'Developer tools with a long extension name', description: 'Project tools and workspace integration.',
  compatibility: 'compatible', status: 'verified-compatible', tier: 1, installedAt: 1,
  active: { languages: [], snippets: 0, themes: [], grammars: [] }, unsupported: [],
  capabilities: { supported: ['workspace.fs.readDirectory'], unsupported: ['workspace.applyEdit'], limitations: ['Read-only workspace access.'] },
  permissions: { declared: ['commands', 'workspace-read', 'views', 'configuration'], approved: [] }
})
useExtensionsStore.setState({
  state: { installed: [extension], activation: { languages: [], snippets: [], themes: [], grammars: [], notes: [] } },
  subscribeHost: () => () => {},
  grantPermissions: async (id, permissions) => {
    const state = useExtensionsStore.getState().state!
    useExtensionsStore.setState({ state: { ...state, installed: state.installed.map(entry => entry.id === id ? { ...entry, permissions: { ...entry.permissions, approved: permissions } } : entry) } })
  }
})
const width = Number(new URLSearchParams(location.search).get('width') ?? 272)
createRoot(document.getElementById('root')!).render(<aside style={{ width, height: '100vh', display: 'flex', flexDirection: 'column' }}><CodeExtensionsPanel text={location.search.includes('hi') ? hi : en} /></aside>)
