// Public surface of the Workspaces feature (PRD §11.4): the Switcher, the /workspaces overview, the
// New workspace modal, and the pure model (tints, permission presets, T20 choreography). Consumers
// import from here.
export * from './workspacesModel'
export { WorkspaceRow, type WorkspaceRowProps } from './WorkspaceRow'
export { WorkspaceSwitcher, type WorkspaceSwitcherProps } from './WorkspaceSwitcher'
export { WorkspaceOverviewRow, type WorkspaceOverviewRowProps } from './WorkspaceOverviewRow'
export { WorkspacesScreen, type WorkspacesScreenProps } from './WorkspacesScreen'
