// Models screen (PRD §11.6): the assembly. A 56 px header with the Add-endpoint action, a tab +
// search toolbar (All / On-device / Cloud / Endpoints, Ctrl+F to filter), the role-default selector,
// the local-compute instrument line, and provider-grouped model rows with J/K navigation. A right
// inspector opens by default on wide screens and as a drawer when a model is selected on narrow
// ones. Overlays: the overflow menu, the placement popover, and the Add-endpoint modal. Controlled
// on data (providers/models/compute/roles come in as props); owns only view state. Not yet mounted.
import { useEffect, useRef, useState } from 'react'
import { Plus, Boxes } from 'lucide-react'
import { Tabs } from '../primitives/Tabs'
import { TextField } from '../primitives/TextField'
import { Button } from '../primitives/Button'
import { Menu, type MenuItem } from '../primitives/Menu'
import { EmptyState } from '../primitives/EmptyState'
import { RoleDefaults } from './RoleDefaults'
import { LocalComputeLine } from './LocalComputeLine'
import { ProviderSection } from './ProviderSection'
import { ModelInspector } from './ModelInspector'
import { PlacementPopover } from './PlacementPopover'
import { AddEndpointModal } from './AddEndpointModal'
import {
  type ModelsTab, type ModelEntry, type ProviderEntry, type LocalCompute, type RoleDefault,
  type OsPlatform, type EndpointDraft, type ModelMenuItem, type PlacementMode, type KeepLoaded,
  MODELS_TABS, MODELS_TAB_LABEL, buildSections, flatModelOrder, moveSelection, matchShortcut,
  isCompactWidth, inspectorDefaultsOpen, modelMenuItems,
  MODELS_EMPTY_TITLE, MODELS_EMPTY_BODY, starterModelActionLabel,
} from './modelsModel'
import './models.css'

export interface ModelsScreenProps {
  providers: readonly ProviderEntry[]
  models: readonly ModelEntry[]
  compute: LocalCompute
  roles: readonly RoleDefault[]
  defaultModelIds?: ReadonlySet<string>
  platform: OsPlatform
  width?: number
  onChangeRole?: (updated: RoleDefault) => void
  onPrimaryAction?: (modelId: string) => void
  onMenuAction?: (modelId: string, item: ModelMenuItem['id']) => void
  onChangePlacement?: (modelId: string, p: { mode: PlacementMode; gpuLayers: number; contextTokens: number; keepLoaded: KeepLoaded }) => void
  onAddEndpoint?: (draft: EndpointDraft, selectedModelIds: string[]) => void
  onRetryProvider?: (providerId: string) => void
  onManageProvider?: (providerId: string) => void
  onDownloadStarter?: () => void
}

type Rect = { left: number; bottom: number; width: number }

export function ModelsScreen(props: ModelsScreenProps): React.JSX.Element {
  const { providers, models, compute, roles, defaultModelIds, platform } = props
  const {
    onChangeRole, onPrimaryAction, onMenuAction, onChangePlacement, onAddEndpoint,
    onRetryProvider, onManageProvider, onDownloadStarter,
  } = props

  const [tab, setTab] = useState<ModelsTab>('all')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [width, setWidth] = useState<number>(props.width ?? 1440)
  const [menu, setMenu] = useState<{ modelId: string; anchorRect: Rect } | null>(null)
  const [addOpen, setAddOpen] = useState(false)

  // Placement popover: an anchor plus the live draft it edits (seeded when opened).
  const [placementFor, setPlacementFor] = useState<{ modelId: string; anchorRect: Rect } | null>(null)
  const [pMode, setPMode] = useState<PlacementMode>('auto')
  const [pLayers, setPLayers] = useState(0)
  const [pContext, setPContext] = useState(0)
  const [pKeep, setPKeep] = useState<KeepLoaded>('5min')

  const searchWrap = useRef<HTMLDivElement>(null)

  // Track viewport width when the host doesn't drive it, so the inspector can dock/undock.
  useEffect(() => {
    if (props.width !== undefined) { setWidth(props.width); return }
    const onResize = (): void => setWidth(window.innerWidth)
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [props.width])

  const compact = isCompactWidth(width)
  const docked = inspectorDefaultsOpen(width)
  const showInspector = docked || selectedId !== null

  const sections = buildSections(providers, models, tab, query)
  const order = flatModelOrder(sections)
  const isEmpty = order.length === 0
  const fastestTps = models.reduce((mx, m) => Math.max(mx, m.speed?.tokensPerSec ?? 0), 0)

  const selectedModel = selectedId ? (models.find((m) => m.id === selectedId) ?? null) : null
  const selectedProvider = selectedModel ? providers.find((p) => p.id === selectedModel.providerId) : undefined

  const tabItems = MODELS_TABS.map((t) => ({
    id: t, label: MODELS_TAB_LABEL[t],
    count: flatModelOrder(buildSections(providers, models, t, '')).length,
  }))

  // Live placement draft data for the popover, derived from the model being placed + the machine.
  const placementModel = placementFor ? (models.find((m) => m.id === placementFor.modelId) ?? null) : null
  const pTotalLayers = placementModel?.layerCount ?? placementModel?.placement?.totalLayers ?? 32
  const pWeightsGb = (placementModel?.sizeBytes ?? 0) / (1024 ** 3)
  const pKvPerK = Math.max(0.03, (pTotalLayers / 32) * 0.125) // KV-cache GB per 1K tokens (UI estimate)
  const pMaxCtx = placementModel?.maxContextTokens ?? placementModel?.contextTokens ?? 8192
  const freeVramGb = Math.max(0, compute.vramTotalGb - compute.vramUsedGb)
  const pEstTps = placementModel?.speed?.tokensPerSec

  const openPlacement = (modelId: string, anchorRect: Rect): void => {
    const m = models.find((x) => x.id === modelId)
    const total = m?.layerCount ?? m?.placement?.totalLayers ?? 32
    setPMode(m?.placement ? (m.placement.onGpu ? 'gpu' : 'cpu') : 'auto')
    setPLayers(m?.placement?.gpuLayers ?? total)
    setPContext(m?.contextTokens ?? 0)
    setPKeep('5min')
    setPlacementFor({ modelId, anchorRect })
  }
  const emitPlacement = (next: { mode: PlacementMode; gpuLayers: number; contextTokens: number; keepLoaded: KeepLoaded }): void => {
    if (placementFor) onChangePlacement?.(placementFor.modelId, next)
  }

  const menuModel = menu ? models.find((m) => m.id === menu.modelId) : undefined
  let menuItems: MenuItem[] = []
  if (menu && menuModel) {
    const mid = menu.modelId
    menuItems = modelMenuItems(menuModel).map((mi) => ({
      id: mi.id, label: mi.label, destructive: mi.destructive ?? false,
      onSelect: () => { onMenuAction?.(mid, mi.id); setMenu(null) },
    }))
  }

  const focusSearch = (): void => { searchWrap.current?.querySelector('input')?.focus() }
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const t = e.target as HTMLElement
    const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable
    const s = matchShortcut(e.key, e.ctrlKey || e.metaKey)
    if (!s) return
    if (s === 'filter') { e.preventDefault(); focusSearch(); return }
    if (typing) return
    if (s === 'down' || s === 'up') {
      e.preventDefault(); setSelectedId((cur) => moveSelection(order, cur, s === 'down' ? 1 : -1)); return
    }
    if (s === 'set-default' && selectedId) onMenuAction?.(selectedId, 'default')
  }

  return (
    <div className={`ap-models${compact ? ' is-compact' : ''}${showInspector ? ' has-inspector' : ''}`} onKeyDown={onKeyDown}>
      <header className="ap-models-header">
        <h2 className="ap-models-title t-title-s">Models</h2>
        <Button variant="primary" size="s" leadingIcon={<Plus size={14} />} onClick={() => setAddOpen(true)}>Add endpoint</Button>
      </header>

      <div className="ap-models-toolbar">
        <Tabs variant="pill" tabs={tabItems} value={tab} onChange={(id) => setTab(id as ModelsTab)}
          label="Model tabs" className="ap-models-tabs" />
        <div className="ap-models-search" ref={searchWrap}>
          <TextField variant="search" placeholder="Filter models  (Ctrl+F)" value={query} onChange={setQuery} />
        </div>
      </div>

      <RoleDefaults roles={roles} models={models} {...(onChangeRole ? { onChange: onChangeRole } : {})} />

      {tab === 'all' || tab === 'on-device' ? <LocalComputeLine compute={compute} compact={compact} /> : null}

      <div className="ap-models-body">
        <div className="ap-models-main">
          <div className="ap-models-list" role="list" aria-label="Models by provider">
            {isEmpty ? (
              <EmptyState
                icon={<Boxes size={20} />}
                title={MODELS_EMPTY_TITLE}
                description={MODELS_EMPTY_BODY}
                action={{ label: starterModelActionLabel(), variant: 'primary', ...(onDownloadStarter ? { onClick: onDownloadStarter } : {}) }}
                aria-label="No models"
              />
            ) : (
              sections.map((section) => (
                <ProviderSection
                  key={section.provider.id}
                  section={section}
                  fastestTps={fastestTps}
                  selectedId={selectedId}
                  compact={compact}
                  {...(defaultModelIds ? { defaultModelIds } : {})}
                  onSelect={(id) => setSelectedId(id)}
                  onPrimaryAction={(id) => onPrimaryAction?.(id)}
                  onOpenPlacement={openPlacement}
                  onOpenMenu={(id, rect) => setMenu({ modelId: id, anchorRect: rect })}
                  onRetry={(pid) => onRetryProvider?.(pid)}
                  onManage={(pid) => onManageProvider?.(pid)}
                />
              ))
            )}
          </div>
        </div>
        {showInspector ? (
          <div className={`ap-models-inspector${compact ? ' is-drawer' : ''}`}>
            <ModelInspector
              model={selectedModel}
              {...(selectedProvider ? { provider: selectedProvider } : {})}
              {...(selectedId ? { onClose: () => setSelectedId(null) } : {})}
            />
          </div>
        ) : null}
      </div>
      <Menu open={menu !== null} items={menuItems} anchorRect={menu?.anchorRect ?? null} onClose={() => setMenu(null)} />

      <PlacementPopover
        open={placementFor !== null}
        anchorRect={placementFor?.anchorRect ?? null}
        modelName={placementModel?.name ?? ''}
        totalLayers={pTotalLayers}
        weightsGb={pWeightsGb}
        kvGbPerKTok={pKvPerK}
        maxContextTokens={pMaxCtx}
        freeVramGb={freeVramGb}
        hasGpu={compute.hasGpu}
        {...(pEstTps !== undefined ? { estTps: pEstTps } : {})}
        mode={pMode}
        gpuLayers={pLayers}
        contextTokens={pContext}
        keepLoaded={pKeep}
        onChangeMode={(m) => { setPMode(m); emitPlacement({ mode: m, gpuLayers: pLayers, contextTokens: pContext, keepLoaded: pKeep }) }}
        onChangeLayers={(l) => { setPLayers(l); emitPlacement({ mode: pMode, gpuLayers: l, contextTokens: pContext, keepLoaded: pKeep }) }}
        onChangeContext={(c) => { setPContext(c); emitPlacement({ mode: pMode, gpuLayers: pLayers, contextTokens: c, keepLoaded: pKeep }) }}
        onChangeKeepLoaded={(k) => { setPKeep(k); emitPlacement({ mode: pMode, gpuLayers: pLayers, contextTokens: pContext, keepLoaded: k }) }}
        onClose={() => setPlacementFor(null)}
      />

      <AddEndpointModal
        open={addOpen}
        platform={platform}
        onClose={() => setAddOpen(false)}
        onSave={(draft, ids) => { onAddEndpoint?.(draft, ids); setAddOpen(false) }}
      />
    </div>
  )
}

