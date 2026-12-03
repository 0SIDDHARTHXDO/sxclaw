/**
 * Contributed sidebar view host (Session F).
 *
 * Renders real contributors from enabled packages: a container header, its tree views,
 * tree/title menu commands, safe keybinding hints and honest loading/permission/error/
 * inactive states. Every node comes from the extension's actual TreeDataProvider through
 * the host; the renderer never fabricates rows. Keyboard navigation follows the ARIA tree
 * pattern, and context menus are filtered by the manifest's `when` clauses.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ExtensionCommandContribution, ExtensionTreeItem } from '@openassist/shared-contracts'
import { ChevronDown, ChevronRight, Pin, PinOff, RefreshCw, ShieldAlert } from 'lucide-react'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import { useCodeStore } from './code-store'
import { useExtensionsStore } from './extensions-store'
import { useExtensionTreeStore, type TreeViewState } from './extension-tree-store'
import { ContributionCommandIcon, ExtensionIcon } from './extension-icons'
import { CodeExtensionWebview } from './CodeExtensionWebview'
import {
  extensionStatus,
  viewKey,
  viewMenuItems,
  visibleViews,
  type ContributedContainer,
  type ContributedView,
  type WhenContext
} from './extension-ui'

type LocalizedText = Record<keyof typeof en, string>

const extnameOf = (path: string | null): string | null => {
  if (path === null) return null
  const name = path.split(/[\\/]/u).pop() ?? ''
  const dot = name.lastIndexOf('.')
  return dot <= 0 ? null : name.slice(dot)
}

const viewStateOf = (views: Readonly<Record<string, TreeViewState>>, extensionId: string, viewId: string): TreeViewState =>
  views[viewKey(extensionId, viewId)] ?? {
    status: 'idle',
    nodes: {},
    rootHandles: [],
    children: {},
    expanded: [],
    loadingChildren: [],
    generation: 0,
    error: null,
    notice: null
  }

export function CodeExtensionViewHost({
  container,
  text
}: {
  readonly container: ContributedContainer
  readonly text: LocalizedText
}): React.JSX.Element {
  const workspace = useCodeStore((state) => state.workspace)
  const activeTab = useCodeStore((state) => state.activeTab)
  const pinnedViewKeys = useCodeStore((state) => state.pinnedViewKeys)
  const togglePinnedViewKey = useCodeStore((state) => state.togglePinnedViewKey)
  const setSidebarTab = useCodeStore((state) => state.setSidebarTab)
  const host = useExtensionsStore((state) => state.hosts[container.extension.id] ?? null)
  const views = useExtensionTreeStore((state) => state.views)
  const treeEpoch = useExtensionTreeStore((state) => state.epoch)
  const selected = useExtensionTreeStore((state) => state.selected)
  const openView = useExtensionTreeStore((state) => state.openView)
  const refresh = useExtensionTreeStore((state) => state.refresh)
  const toggle = useExtensionTreeStore((state) => state.toggle)
  const select = useExtensionTreeStore((state) => state.select)
  const runNodeCommand = useExtensionTreeStore((state) => state.runNodeCommand)
  const runViewCommand = useExtensionTreeStore((state) => state.runViewCommand)
  const runContextCommand = useExtensionTreeStore((state) => state.runContextCommand)
  const dismissNotice = useExtensionTreeStore((state) => state.dismissNotice)
  const [menu, setMenu] = useState<{ node: ExtensionTreeItem; viewId: string; x: number; y: number } | null>(null)
  const treeRef = useRef<HTMLDivElement | null>(null)

  const context: WhenContext = useMemo(() => ({
    workspaceFolderCount: workspace === null ? 0 : 1,
    workspaceName: workspace?.name ?? null,
    resourceExtname: extnameOf(activeTab),
    resourceLangId: null,
    editorFocus: false
  }), [workspace, activeTab])

  const visible = useMemo(() => {
    const viewsForContainer = visibleViews(container, context)
    const pinned = new Set(pinnedViewKeys)
    return [...viewsForContainer].sort((a, b) => {
      const pinnedA = pinned.has(viewKey(container.extension.id, a.view.id))
      const pinnedB = pinned.has(viewKey(container.extension.id, b.view.id))
      if (pinnedA !== pinnedB) return pinnedA ? -1 : 1
      return 0
    })
  }, [container, context, pinnedViewKeys])

  // Open (and therefore activate) each applicable view exactly once per mount/workspace.
  const viewSignature = visible.map((entry) => entry.view.id).join('|')
  useEffect(() => {
    if (!container.extension.enabled) return
    for (const entry of visible) {
      if (entry.view.type === 'webview') continue
      void openView(container.extension, entry.view.id)
    }
    // The signature is the dependency: view objects are recreated by useMemo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [container.extension.id, container.extension.enabled, viewSignature, workspace?.path, treeEpoch, openView])

  // Providers that returned Collapsed/Expanded nodes get their Expanded nodes opened once.
  useEffect(() => {
    for (const entry of visible) {
      if (entry.view.type === 'webview') continue
      const state = viewStateOf(views, container.extension.id, entry.view.id)
      if (state.status !== 'ready') continue
      for (const node of Object.values(state.nodes)) {
        if (node.collapsibleState !== 2) continue
        if (state.expanded.includes(node.handle) || state.loadingChildren.includes(node.handle)) continue
        void toggle(container.extension.id, entry.view.id, node)
      }
    }
  }, [views, visible, container.extension.id, toggle])

  useEffect(() => {
    if (menu === null) return
    const close = (event: Event): void => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return
      setMenu(null)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [menu])

  const status = extensionStatus(container.extension, host)
  const containerPinned = container.pinned

  const focusRow = (handle: number): void => {
    const root = treeRef.current
    if (root === null) return
    const row = root.querySelector<HTMLElement>(`[data-tree-row][data-handle="${handle}"]`)
    row?.focus()
  }

  const onTreeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-tree-row]')
    if (row === null) return
    const handle = Number(row.dataset['handle'])
    if (!Number.isInteger(handle)) return
    const state = viewStateOf(views, container.extension.id, row.dataset['viewId'] ?? '')
    const node = state.nodes[handle]
    if (node === undefined) return
    const rows = [...(treeRef.current?.querySelectorAll<HTMLElement>('[data-tree-row]') ?? [])]
    const index = rows.indexOf(row)
    const viewId = row.dataset['viewId'] ?? ''
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusRow(Number(rows[Math.min(index + 1, rows.length - 1)]?.dataset['handle']))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusRow(Number(rows[Math.max(index - 1, 0)]?.dataset['handle']))
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusRow(Number(rows[0]?.dataset['handle']))
    } else if (event.key === 'End') {
      event.preventDefault()
      focusRow(Number(rows[rows.length - 1]?.dataset['handle']))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      if (node.collapsibleState !== 0 && !state.expanded.includes(handle)) void toggle(container.extension.id, viewId, node)
      else {
        const child = state.children[handle]?.[0]
        if (child !== undefined) focusRow(child)
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      if (state.expanded.includes(handle)) void toggle(container.extension.id, viewId, node)
      else {
        const parentRow = row.closest('ul')?.closest('li')?.querySelector<HTMLElement>(':scope > [data-tree-row]')
        if (parentRow !== null) parentRow?.focus()
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (node.command !== null) void runNodeCommand(container.extension.id, viewId, node)
      else if (node.collapsibleState !== 0) void toggle(container.extension.id, viewId, node)
    } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      const rect = row.getBoundingClientRect()
      setMenu({ node, viewId, x: rect.left + 12, y: rect.bottom })
    }
  }

  const renderNodes = (extensionId: string, viewId: string, state: TreeViewState, handles: readonly number[], depth: number): React.JSX.Element => (
    <ul className="code-ext-tree-list" role="group">
      {handles.map((handle, index) => {
        const node = state.nodes[handle]
        if (node === undefined) return null
        const expanded = state.expanded.includes(handle)
        const loading = state.loadingChildren.includes(handle)
        const isSelected = (selected[viewKey(extensionId, viewId)] ?? null) === handle
        return (
          <li
            key={handle}
            role="treeitem"
            aria-level={depth + 1}
            aria-selected={isSelected}
            {...(node.collapsibleState === 0 ? {} : { 'aria-expanded': expanded })}
            data-node-id={node.id ?? undefined}
            data-context-value={node.contextValue ?? undefined}
          >
            <div
              className="code-ext-tree-row"
              data-tree-row
              data-handle={handle}
              data-view-id={viewId}
              tabIndex={isSelected || ((selected[viewKey(extensionId, viewId)] ?? null) === null && index === 0 && depth === 0) ? 0 : -1}
              style={{ paddingLeft: `${6 + depth * 14}px` }}
              onClick={() => {
                select(extensionId, viewId, handle)
                if (node.collapsibleState !== 0) void toggle(extensionId, viewId, node)
                else if (node.command !== null) void runNodeCommand(extensionId, viewId, node)
              }}
              onDoubleClick={() => {
                if (node.command !== null) void runNodeCommand(extensionId, viewId, node)
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                select(extensionId, viewId, handle)
                setMenu({ node, viewId, x: event.clientX, y: event.clientY })
              }}
              title={node.tooltip ?? undefined}
            >
              <span className="code-ext-tree-chevron" aria-hidden="true">
                {node.collapsibleState === 0 ? null : loading ? (
                  <span className="code-ext-tree-spinner" />
                ) : expanded ? (
                  <ChevronDown size={13} />
                ) : (
                  <ChevronRight size={13} />
                )}
              </span>
              <ExtensionIcon icon={node.icon} extensionId={extensionId} size={14} />
              <span className="code-ext-tree-label">{node.label}</span>
              {node.description !== null && <span className="code-ext-tree-description">{node.description}</span>}
            </div>
            {expanded && !loading && renderNodes(extensionId, viewId, state, state.children[handle] ?? [], depth + 1)}
          </li>
        )
      })}
    </ul>
  )

  const resolvedMenuItems = menu === null
    ? []
    : viewMenuItems(container, menu.viewId, 'viewItemContext', context, menu.node.contextValue)

  return (
    <div className="code-ext-views" data-extension-id={container.extension.id} data-container-id={container.container.id} data-status={status}>
      <header className="code-ext-container-head">
        <div className="code-ext-container-title">
          <strong>{container.container.title}</strong>
          <small>{container.extension.displayName ?? container.extension.id}</small>
        </div>
        <div className="code-ext-container-actions">
          <span className="code-ext-status-pill" data-status={status} title={text.codeExtensionStatusHint}>
            {status === 'verified-compatible'
              ? text.codeExtensionStatusVerified
              : status === 'partially-compatible'
                ? text.codeExtensionStatusPartial
                : status === 'activation-failed'
                  ? text.codeExtensionStatusFailed
                  : status === 'disabled'
                    ? text.codeExtensionStatusDisabled
                    : text.codeExtensionStatusUnsupported}
          </span>
          <button
            type="button"
            className="code-ext-icon-button"
            data-pinned={containerPinned}
            aria-pressed={containerPinned}
            aria-label={containerPinned ? text.codeExtensionUnpinContainer : text.codeExtensionPinContainer}
            title={containerPinned ? text.codeExtensionUnpinContainer : text.codeExtensionPinContainer}
            onClick={() => togglePinnedViewKey(container.key)}
          >
            {containerPinned ? <PinOff size={13} /> : <Pin size={13} />}
          </button>
        </div>
      </header>

      {visible.length === 0 ? (
        <div className="code-ext-view-empty">{text.codeExtensionNoViewsHere}</div>
      ) : visible.map((entry: ContributedView) => {
        const view = entry.view
        const isWebview = view.type === 'webview'
        const state = viewStateOf(views, container.extension.id, view.id)
        const pinned = pinnedViewKeys.includes(viewKey(container.extension.id, view.id))
        const titleItems = viewMenuItems(container, view.id, 'viewTitle', context)
        const titleCommands = titleItems
          .map((item) => container.extension.contributions.commands.find((command) => command.id === item.command))
          .filter((command): command is ExtensionCommandContribution => command !== undefined)
        return (
          <section className="code-ext-view" data-view-id={view.id} data-view-type={view.type} data-view-state={isWebview ? 'webview' : state.status} key={view.id} aria-labelledby={`ext-view-${view.id}`}>
            <header className="code-ext-view-head">
              <h3 id={`ext-view-${view.id}`}>{view.name}</h3>
              <div className="code-ext-view-actions">
                {titleCommands.map((command) => (
                  <button
                    key={command.id}
                    type="button"
                    className="code-ext-icon-button code-ext-title-command"
                    data-command={command.id}
                    aria-label={command.title}
                    title={command.title}
                    onClick={() => {
                      void (async () => {
                        await runViewCommand(container.extension.id, view.id, command.id)
                        await refresh(container.extension.id, view.id)
                      })()
                    }}
                  >
                    <ContributionCommandIcon raw={command.icon} extensionId={container.extension.id} />
                  </button>
                ))}
                {!isWebview && (
                  <button
                    type="button"
                    className="code-ext-icon-button"
                    aria-label={fill(text.codeExtensionRefreshView, { view: view.name })}
                    title={text.codeExtensionRefreshView}
                    onClick={() => void refresh(container.extension.id, view.id)}
                  >
                    <RefreshCw size={13} />
                  </button>
                )}
                <button
                  type="button"
                  className="code-ext-icon-button"
                  data-pinned={pinned}
                  aria-pressed={pinned}
                  aria-label={pinned ? text.codeExtensionUnpinView : text.codeExtensionPinView}
                  title={pinned ? text.codeExtensionUnpinView : text.codeExtensionPinView}
                  onClick={() => togglePinnedViewKey(viewKey(container.extension.id, view.id))}
                >
                  {pinned ? <PinOff size={13} /> : <Pin size={13} />}
                </button>
              </div>
            </header>

            {isWebview ? (
              <CodeExtensionWebview extension={container.extension} view={view} text={text} />
            ) : state.status === 'needs-permission' ? (
              <div className="code-ext-view-state" data-state="needs-permission">
                <ShieldAlert size={15} aria-hidden="true" />
                <p>{text.codeExtensionViewNeedsPermission}</p>
                <button type="button" className="code-text-button" onClick={() => setSidebarTab('extensions')}>
                  {text.codeExtensionViewReviewPermissions}
                </button>
              </div>
            ) : state.status === 'inactive' ? (
              <div className="code-ext-view-state" data-state="inactive">{text.codeExtensionViewInactive}</div>
            ) : state.status === 'error' ? (
              <div className="code-ext-view-state" data-state="error" role="alert">
                <p>{state.error ?? text.codeExtensionViewError}</p>
                <button type="button" className="code-text-button" onClick={() => void refresh(container.extension.id, view.id)}>
                  {text.codeExtensionViewRetry}
                </button>
              </div>
            ) : state.status === 'loading' && state.rootHandles.length === 0 ? (
              <div className="code-ext-view-state" data-state="loading" aria-busy="true">{text.codeExtensionViewLoading}</div>
            ) : state.status === 'empty' ? (
              <div className="code-ext-view-state" data-state="empty">{text.codeExtensionViewEmpty}</div>
            ) : state.rootHandles.length === 0 && state.status === 'ready' ? (
              <div className="code-ext-view-state" data-state="empty">{text.codeExtensionViewEmpty}</div>
            ) : (
              <div className="code-ext-tree" ref={treeRef}>
                <div role="tree" aria-label={view.name} onKeyDown={onTreeKeyDown}>
                  {renderNodes(container.extension.id, view.id, state, state.rootHandles, 0)}
                </div>
              </div>
            )}
            {!isWebview && state.notice !== null && (
              <div className="code-ext-view-notice" role="status">
                <span>{state.notice}</span>
                <button type="button" className="code-text-button" onClick={() => dismissNotice(container.extension.id, view.id)}>
                  {text.codeExtensionDismissNotice}
                </button>
              </div>
            )}
          </section>
        )
      })}

      {menu !== null && resolvedMenuItems.length > 0 && (
        <div
          className="code-ext-context-menu"
          role="menu"
          aria-label={text.codeExtensionViewMenu}
          style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.min(menu.y, window.innerHeight - 180) }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {resolvedMenuItems.map((item) => {
            const command = container.extension.contributions.commands.find((candidate) => candidate.id === item.command)
            if (command === undefined) return null
            return (
              <button
                key={item.command}
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null)
                  void runContextCommand(container.extension.id, menu.viewId, item.command, menu.node)
                }}
              >
                <ContributionCommandIcon raw={command.icon} extensionId={container.extension.id} size={12} />
                {command.title}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
