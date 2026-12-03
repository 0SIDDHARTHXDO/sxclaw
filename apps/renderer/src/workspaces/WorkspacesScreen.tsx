// Workspaces screen (PRD §11.4 /workspaces). The overview: a 56 px header ("Workspaces" + New
// workspace), a column-headed grid of 52 px WorkspaceOverviewRows (most-recently-active first), and,
// when a row is selected, an Inspector with six tabs (General / Folders / Apps / Permissions /
// Defaults / Danger). "New workspace" opens a 600 px modal (Name + tint, Folders, Permission preset,
// Defaults). The Permissions inspector renders the preset matrix verbatim with per-cell tone colour
// and the never-Allow note; Danger archives or deletes behind a confirm dialog (delete is type-to-
// confirm). Presentational: all data + callbacks come from props; nowMs is passed in for determinism.
import { useEffect, useMemo, useState } from 'react'
import {
  Plus, Trash2, Archive, FolderPlus, ArrowLeftRight, HardDrive, Cloud,
  MonitorOff, AppWindow, MonitorCheck, Check, X, type LucideIcon,
} from 'lucide-react'
import { Button } from '../primitives/Button'
import { IconButton } from '../primitives/IconButton'
import { TextField } from '../primitives/TextField'
import { Select } from '../primitives/Select'
import { Tabs, type TabItem } from '../primitives/Tabs'
import { Modal, ConfirmDialog } from '../primitives/Modal'
import { EmptyState } from '../primitives/EmptyState'
import { WorkspaceOverviewRow } from './WorkspaceOverviewRow'
import './workspaces.css'
import {
  sortWorkspaces, newWorkspaceDraft, canCreateWorkspace, workspaceTintVar, formatLastActive,
  folderCountLabel, offlineFoldersNote, WORKSPACE_TINTS, TINT_LABEL, RESIDENCY_LABEL,
  COMPUTER_SCOPE_LABEL, WORKSPACE_INSPECTOR_TABS, INSPECTOR_TAB_LABEL, PERMISSION_CAPABILITIES,
  PERMISSION_LABEL, PRESET_ORDER, PRESET_LABEL, PRESET_MATRIX, permissionTone, NEVER_ALLOW_NOTE,
  DEFAULT_PRESET, SWITCHER_EMPTY_HINT,
  type Workspace, type WorkspaceTint, type WorkspaceInspectorTab, type PermissionPreset,
  type NewWorkspaceDraft, type ComputerScope,
} from './workspacesModel'

const SCOPE_ICON: Record<ComputerScope, LucideIcon> = {
  none: MonitorOff, apps: AppWindow, full: MonitorCheck,
}
const DEFAULT_AGENTS = ['General', 'Researcher', 'Builder', 'Analyst']
const DEFAULT_MODELS = ['Opus 4.8', 'Sonnet 5', 'Haiku 4.5']
const MODE_OPTIONS = [
  { value: 'ask', label: 'Ask each time' },
  { value: 'auto', label: 'Auto-approve in scope' },
]
const PRESET_BLURB: Record<PermissionPreset, string> = {
  careful: 'Asks before most actions',
  balanced: 'Writes in chosen folders; asks for the rest',
  trusted: 'Fewer prompts inside the sandbox',
}
export interface WorkspacesScreenProps {
  workspaces: readonly Workspace[]
  activeId?: string | null
  nowMs: number
  /** Under 1280 px the overview hides the default-model and computer columns (§11.4 pt13). */
  compact?: boolean
  agentOptions?: readonly string[]
  modelOptions?: readonly string[]
  onCreateWorkspace?: (draft: NewWorkspaceDraft) => void
  onSwitchWorkspace?: (ws: Workspace) => void
  onChangePreset?: (ws: Workspace, preset: PermissionPreset) => void
  onChangeDefaults?: (ws: Workspace, patch: { defaultAgent?: string; defaultModel?: string }) => void
  onArchiveWorkspace?: (ws: Workspace) => void
  onDeleteWorkspace?: (ws: Workspace) => void
  className?: string
}
export function WorkspacesScreen(props: WorkspacesScreenProps): React.JSX.Element {
  const { workspaces, activeId, nowMs, compact = false, className } = props
  const { onCreateWorkspace, onSwitchWorkspace, onChangePreset, onChangeDefaults, onArchiveWorkspace, onDeleteWorkspace } = props
  const agentOptions = props.agentOptions ?? DEFAULT_AGENTS
  const modelOptions = props.modelOptions ?? DEFAULT_MODELS

  const sorted = useMemo(() => sortWorkspaces(workspaces), [workspaces])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const selected = useMemo(() => sorted.find((w) => w.id === selectedId) ?? null, [sorted, selectedId])

  return (
    <section className={`ap-workspaces${className ? ` ${className}` : ''}`}>
      <header className="ap-workspaces-header">
        <h1 className="ap-workspaces-title t-title-l">Workspaces</h1>
        <Button variant="primary" size="m" leadingIcon={<Plus size={16} strokeWidth={2} />} onClick={() => setCreating(true)}>
          New workspace
        </Button>
      </header>
      <div className="ap-workspaces-body">
        {workspaces.length === 0 ? (
          <div className="ap-workspaces-empty-wrap">
            <EmptyState
              icon={<FolderPlus size={20} />}
              title="No workspaces yet"
              description={SWITCHER_EMPTY_HINT}
              action={{ label: 'New workspace', variant: 'primary', leadingIcon: <Plus size={16} strokeWidth={2} />, onClick: () => setCreating(true) }}
            />
          </div>
        ) : (
          <>
            {/* @APPEND-WS-GRID */}
            <div className={`ap-wso-grid${compact ? ' is-compact' : ''}`} role="grid" aria-label="Workspaces" aria-rowcount={sorted.length}>
              <div className="ap-wso-head" role="row" aria-hidden>
                <span>Name</span>
                <span>Folders</span>
                <span>Agent</span>
                {!compact ? <span>Model</span> : null}
                {!compact ? <span>Computer</span> : null}
                <span>Activity</span>
                <span className="ap-wso-head-r">Last active</span>
              </div>
              {sorted.map((w) => (
                <WorkspaceOverviewRow
                  key={w.id}
                  workspace={w}
                  nowMs={nowMs}
                  selected={w.id === selectedId}
                  compact={compact}
                  onSelect={() => setSelectedId(w.id)}
                  {...(onSwitchWorkspace ? { onSwitch: () => onSwitchWorkspace(w) } : {})}
                />
              ))}
            </div>
            {selected ? (
              <WorkspaceInspector
                key={selected.id}
                workspace={selected}
                nowMs={nowMs}
                active={selected.id === activeId}
                agentOptions={agentOptions}
                modelOptions={modelOptions}
                {...(onSwitchWorkspace ? { onSwitch: () => onSwitchWorkspace(selected) } : {})}
                {...(onChangePreset ? { onChangePreset: (p: PermissionPreset) => onChangePreset(selected, p) } : {})}
                {...(onChangeDefaults ? { onChangeDefaults: (patch: { defaultAgent?: string; defaultModel?: string }) => onChangeDefaults(selected, patch) } : {})}
                {...(onArchiveWorkspace ? { onArchive: () => onArchiveWorkspace(selected) } : {})}
                {...(onDeleteWorkspace ? { onDelete: () => onDeleteWorkspace(selected) } : {})}
              />
            ) : null}
          </>
        )}
      </div>
      {/* @APPEND-WS-MODAL-MOUNT */}
      <NewWorkspaceModal
        open={creating}
        agentOptions={agentOptions}
        modelOptions={modelOptions}
        onClose={() => setCreating(false)}
        {...(onCreateWorkspace ? { onCreate: onCreateWorkspace } : {})}
      />
    </section>
  )
}
// @APPEND-WS-INSPECTOR
function WorkspaceInspector(props: {
  workspace: Workspace
  nowMs: number
  active?: boolean
  agentOptions: readonly string[]
  modelOptions: readonly string[]
  onSwitch?: () => void
  onChangePreset?: (preset: PermissionPreset) => void
  onChangeDefaults?: (patch: { defaultAgent?: string; defaultModel?: string }) => void
  onArchive?: () => void
  onDelete?: () => void
}): React.JSX.Element {
  const { workspace: ws, nowMs, active, agentOptions, modelOptions } = props
  const { onSwitch, onChangePreset, onChangeDefaults, onArchive, onDelete } = props
  const [tab, setTab] = useState<WorkspaceInspectorTab>('general')
  const [preset, setPreset] = useState<PermissionPreset>(ws.preset ?? DEFAULT_PRESET)
  const [confirm, setConfirm] = useState<null | 'archive' | 'delete'>(null)
  const tabs: TabItem[] = WORKSPACE_INSPECTOR_TABS.map((t) => ({ id: t, label: INSPECTOR_TAB_LABEL[t] }))
  const Scope = SCOPE_ICON[ws.computerScope]
  const ResidencyIcon = ws.residency === 'hybrid' ? Cloud : HardDrive
  const offline = offlineFoldersNote(ws)
  const choosePreset = (p: PermissionPreset): void => { setPreset(p); onChangePreset?.(p) }

  return (
    <aside className="ap-ws-inspector" aria-label={`${ws.name} settings`}>
      <div className="ap-ws-inspector-head">
        <span className="ap-ws-inspector-dot" style={{ background: workspaceTintVar(ws.tint) }} aria-hidden />
        <span className="ap-ws-inspector-name">{ws.name}</span>
        {active ? (
          <span className="ap-ws-inspector-badge t-caps-xs">Current</span>
        ) : (
          <Button variant="secondary" size="s" leadingIcon={<ArrowLeftRight size={14} />} onClick={onSwitch}>Switch</Button>
        )}
      </div>
      <Tabs variant="underline" label="Workspace settings" tabs={tabs} value={tab} onChange={(v) => setTab(v as WorkspaceInspectorTab)} className="ap-ws-inspector-tabs" />
      <div className="ap-ws-inspector-body">
        {/* @APPEND-WS-INSPECTOR-TABS */}
        {tab === 'general' ? (
          <dl className="ap-ws-deflist">
            <InfoRow label="Colour" value={TINT_LABEL[ws.tint]} />
            <InfoRow label="Residency" value={RESIDENCY_LABEL[ws.residency]} icon={<ResidencyIcon size={12} strokeWidth={2} />} />
            <InfoRow label="Last active" value={formatLastActive(ws.lastActiveMs, nowMs)} />
            <InfoRow label="Running" value={String(ws.runningCount)} />
            <InfoRow label="Waiting" value={String(ws.waitingCount)} />
          </dl>
        ) : null}
        {tab === 'folders' ? (
          <div className="ap-ws-pane">
            <p className="ap-ws-pane-lead">{folderCountLabel(ws.folderCount)} in this workspace.</p>
            {offline ? <p className="ap-ws-pane-warn">{offline}</p> : null}
            <p className="ap-ws-pane-note">Folders scope what agents here can read and write.</p>
          </div>
        ) : null}
        {tab === 'apps' ? (
          <div className="ap-ws-pane">
            <p className="ap-ws-pane-lead"><Scope size={14} strokeWidth={2} aria-hidden /> {COMPUTER_SCOPE_LABEL[ws.computerScope]}</p>
            <p className="ap-ws-pane-note">Controls whether agents may drive apps or the whole computer during runs.</p>
          </div>
        ) : null}
        {tab === 'permissions' ? (
          <div className="ap-ws-pane">
            <PresetPicker value={preset} onChange={choosePreset} />
            <PermissionMatrix preset={preset} />
            <p className="ap-ws-never t-caps-xs">{NEVER_ALLOW_NOTE}</p>
          </div>
        ) : null}
        {tab === 'defaults' ? (
          <div className="ap-ws-pane ap-ws-defaults">
            <Field label="Default agent">
              <Select label="Default agent" options={agentOptions.map((a) => ({ value: a, label: a }))} value={ws.defaultAgent}
                onChange={(v) => onChangeDefaults?.({ defaultAgent: v as string })} />
            </Field>
            <Field label="Default model">
              <Select label="Default model" options={modelOptions.map((m) => ({ value: m, label: m }))} value={ws.defaultModel}
                onChange={(v) => onChangeDefaults?.({ defaultModel: v as string })} />
            </Field>
          </div>
        ) : null}
        {tab === 'danger' ? (
          <div className="ap-ws-pane ap-ws-danger">
            <p className="ap-ws-pane-note">Archiving hides the workspace but keeps its folders and history. Deleting removes the workspace record; your files on disk are untouched.</p>
            <div className="ap-ws-danger-actions">
              <Button variant="secondary" size="m" leadingIcon={<Archive size={14} strokeWidth={2} />} onClick={() => setConfirm('archive')}>Archive workspace</Button>
              <Button variant="danger" size="m" leadingIcon={<Trash2 size={14} strokeWidth={2} />} onClick={() => setConfirm('delete')}>Delete workspace</Button>
            </div>
          </div>
        ) : null}
      </div>
      {/* @APPEND-WS-INSPECTOR-CONFIRM */}
      <ConfirmDialog
        open={confirm === 'archive'}
        title={`Archive ${ws.name}?`}
        consequence="It moves out of the switcher but keeps its folders, context, and history. You can restore it later."
        confirmLabel="Archive"
        onCancel={() => setConfirm(null)}
        onConfirm={() => { onArchive?.(); setConfirm(null) }}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        title={`Delete ${ws.name}?`}
        consequence="This removes the workspace and its saved permissions. Files on your disk are not touched. This can't be undone."
        confirmLabel="Delete workspace"
        confirmWord={ws.name}
        onCancel={() => setConfirm(null)}
        onConfirm={() => { onDelete?.(); setConfirm(null) }}
      />
    </aside>
  )
}
// @APPEND-WS-MODAL
function InfoRow({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }): React.JSX.Element {
  return (
    <div className="ap-ws-deflist-row">
      <dt className="ap-ws-deflist-key t-caps-xs">{label}</dt>
      <dd className="ap-ws-deflist-val">{icon ? <span className="ap-ws-deflist-icon" aria-hidden>{icon}</span> : null}{value}</dd>
    </div>
  )
}
function Field({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <label className="ap-ws-field">
      <span className="ap-ws-field-label t-caps-xs">{label}</span>
      {children}
    </label>
  )
}
function PresetPicker({ value, onChange }: { value: PermissionPreset; onChange: (p: PermissionPreset) => void }): React.JSX.Element {
  return (
    <div className="ap-ws-presets" role="radiogroup" aria-label="Permission preset">
      {PRESET_ORDER.map((p) => (
        <button key={p} type="button" role="radio" aria-checked={p === value}
          className={`ap-ws-preset${p === value ? ' is-on' : ''}`} onClick={() => onChange(p)}>
          <span className="ap-ws-preset-name">{PRESET_LABEL[p]}</span>
          <span className="ap-ws-preset-desc t-caps-xs">{PRESET_BLURB[p]}</span>
        </button>
      ))}
    </div>
  )
}
function PermissionMatrix({ preset }: { preset: PermissionPreset }): React.JSX.Element {
  return (
    <ul className="ap-ws-matrix">
      {PERMISSION_CAPABILITIES.map((cap) => {
        const cell = PRESET_MATRIX[preset][cap]
        return (
          <li key={cap} className="ap-ws-matrix-row">
            <span className="ap-ws-matrix-cap">{PERMISSION_LABEL[cap]}</span>
            <span className={`ap-ws-matrix-cell is-${permissionTone(cell)}`}>{cell}</span>
          </li>
        )
      })}
    </ul>
  )
}
// @APPEND-WS-TINTPICKER
function TintPicker({ value, onChange }: { value: WorkspaceTint; onChange: (t: WorkspaceTint) => void }): React.JSX.Element {
  return (
    <div className="ap-ws-tints" role="radiogroup" aria-label="Workspace colour">
      {WORKSPACE_TINTS.map((t) => (
        <button key={t} type="button" role="radio" aria-checked={t === value} aria-label={TINT_LABEL[t]}
          className={`ap-ws-tint${t === value ? ' is-on' : ''}`} style={{ background: workspaceTintVar(t) }} onClick={() => onChange(t)}>
          {t === value ? <Check size={14} strokeWidth={3} aria-hidden /> : null}
        </button>
      ))}
    </div>
  )
}
// @APPEND-WS-NEWMODAL
function NewWorkspaceModal(props: {
  open: boolean
  agentOptions: readonly string[]
  modelOptions: readonly string[]
  onClose: () => void
  onCreate?: (draft: NewWorkspaceDraft) => void
}): React.JSX.Element {
  const { open, agentOptions, modelOptions, onClose, onCreate } = props
  const [draft, setDraft] = useState<NewWorkspaceDraft>(newWorkspaceDraft)
  useEffect(() => { if (open) setDraft(newWorkspaceDraft()) }, [open])
  const set = (patch: Partial<NewWorkspaceDraft>): void => setDraft((d) => ({ ...d, ...patch }))
  const addFolder = (): void => setDraft((d) => ({ ...d, folders: [...d.folders, { path: '', access: 'read-write' }] }))
  const setFolderPath = (i: number, path: string): void =>
    setDraft((d) => ({ ...d, folders: d.folders.map((f, idx) => (idx === i ? { ...f, path } : f)) }))
  const setFolderAccess = (i: number, access: 'read' | 'read-write'): void =>
    setDraft((d) => ({ ...d, folders: d.folders.map((f, idx) => (idx === i ? { ...f, access } : f)) }))
  const removeFolder = (i: number): void => setDraft((d) => ({ ...d, folders: d.folders.filter((_, idx) => idx !== i) }))

  const canCreate = canCreateWorkspace(draft)
  const dirty = draft.name.trim().length > 0 || draft.folders.length > 0
  const footer = (
    <>
      <Button variant="secondary" size="l" data-modal-cancel onClick={onClose}>Cancel</Button>
      <Button variant="primary" size="l" data-modal-primary disabled={!canCreate}
        onClick={() => { if (canCreate) { onCreate?.(draft); onClose() } }}>Create workspace</Button>
    </>
  )
  return (
    <Modal open={open} onClose={onClose} title="New workspace" description="Workspaces keep folders, context, and permissions separate." size="l" dirty={dirty} footer={footer}>
      {/* @APPEND-WS-MODAL-SECTIONS */}
      <div className="ap-ws-modal-section">
        <h3 className="ap-ws-modal-section-title t-caps-xs">Name and colour</h3>
        <TextField label="Workspace name" placeholder="e.g. Finance" value={draft.name} onChange={(v) => set({ name: v })} />
        <TintPicker value={draft.tint} onChange={(t) => set({ tint: t })} />
      </div>
      <div className="ap-ws-modal-section">
        <div className="ap-ws-modal-section-head">
          <h3 className="ap-ws-modal-section-title t-caps-xs">Folders</h3>
          <Button variant="ghost" size="s" leadingIcon={<FolderPlus size={14} strokeWidth={2} />} onClick={addFolder}>Add folder</Button>
        </div>
        {draft.folders.length === 0 ? (
          <p className="ap-ws-modal-empty">No folders yet. Agents here start with no file access.</p>
        ) : (
          <ul className="ap-ws-folders">
            {draft.folders.map((f, i) => (
              <li key={i} className="ap-ws-folder-row">
                <TextField className="ap-ws-folder-path" label={`Folder ${i + 1}`} variant="path" placeholder="/path/to/folder" value={f.path} onChange={(v) => setFolderPath(i, v)} />
                <Select label="Access" options={[{ value: 'read', label: 'Read' }, { value: 'read-write', label: 'Read & write' }]}
                  value={f.access} onChange={(v) => setFolderAccess(i, v as 'read' | 'read-write')} />
                <IconButton variant="ghost" size="s" label="Remove folder" icon={<X size={14} />} onClick={() => removeFolder(i)} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* @APPEND-WS-MODAL-SECTIONS-2 */}
      <div className="ap-ws-modal-section">
        <h3 className="ap-ws-modal-section-title t-caps-xs">Permission preset</h3>
        <PresetPicker value={draft.preset} onChange={(p) => set({ preset: p })} />
        <PermissionMatrix preset={draft.preset} />
        <p className="ap-ws-never t-caps-xs">{NEVER_ALLOW_NOTE}</p>
      </div>
      <div className="ap-ws-modal-section ap-ws-defaults">
        <h3 className="ap-ws-modal-section-title t-caps-xs">Defaults</h3>
        <Field label="Default agent">
          <Select label="Default agent" placeholder="Choose an agent" options={agentOptions.map((a) => ({ value: a, label: a }))}
            value={draft.defaultAgent} onChange={(v) => set({ defaultAgent: v as string })} />
        </Field>
        <Field label="Default model">
          <Select label="Default model" placeholder="Choose a model" options={modelOptions.map((m) => ({ value: m, label: m }))}
            value={draft.defaultModel} onChange={(v) => set({ defaultModel: v as string })} />
        </Field>
        <Field label="Default permission mode">
          <Select label="Default permission mode" options={MODE_OPTIONS} value={draft.defaultMode} onChange={(v) => set({ defaultMode: v as string })} />
        </Field>
      </div>
    </Modal>
  )
}
