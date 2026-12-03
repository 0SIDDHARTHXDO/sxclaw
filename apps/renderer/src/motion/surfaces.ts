/**
 * Motion surface registry — the single source of truth for every wired animation.
 *
 * Each entry is ONE distinct animation bound to a real interaction or state:
 *  - id: unique `category.name` (category matches the request's A–J groups)
 *  - trigger: what causes it (mount/hover/press/focus/state/stream/toggle/exit)
 *  - target: the real renderer selector it is applied to
 *  - kind: keyframe animation or transition
 *  - reduced: what reduced-motion users get (static | opacity-only | none)
 *
 * `motion-suite.css` implements every entry as `.ms-<id with dots as dashes>` (or a
 * `[data-ms="id"]` rule); catalog.test.ts fails if registry and CSS drift apart.
 * Only transform/opacity/filter animate — never layout, never editor text, never
 * terminal output. Durations follow the PRD timing table.
 */
import { cssEase, ms, type EaseToken } from './motion'

export const MOTION_CATEGORIES = ['startup', 'navigation', 'editor', 'agent', 'terminal', 'chat', 'micro', 'files', 'settings', 'ambient'] as const
export type MotionCategory = (typeof MOTION_CATEGORIES)[number]
export type MotionTrigger = 'mount' | 'hover' | 'press' | 'focus' | 'state' | 'stream' | 'toggle' | 'exit'
export type ReducedBehavior = 'static' | 'opacity-only' | 'none'

export interface MotionSurface {
  readonly id: string
  readonly category: MotionCategory
  readonly trigger: MotionTrigger
  readonly target: string
  readonly durationMs: number
  readonly easing: EaseToken | 'spring'
  readonly kind: 'keyframe' | 'transition'
  readonly reduced: ReducedBehavior
}

const surface = (
  category: MotionCategory, name: string, trigger: MotionTrigger, target: string,
  durationMs: number, easing: EaseToken | 'spring', kind: 'keyframe' | 'transition' = 'keyframe',
  reduced: ReducedBehavior = 'opacity-only',
): MotionSurface => ({ id: `${category}.${name}`, category, trigger, target, durationMs, easing, kind, reduced })

// ── A. Application startup & opening experience (20) ─────────────────────────
export const STARTUP: readonly MotionSurface[] = [
  surface('startup', 'shell-materialize', 'mount', '.app-shell', 620, 'enter', 'keyframe', 'opacity-only'),
  surface('startup', 'logo-reveal', 'mount', '.brand-mark', 480, 'enter'),
  surface('startup', 'logo-breathe', 'state', '.brand-mark', 3600, 'inOut'),
  surface('startup', 'layered-materialize', 'mount', '.app-shell > *', 520, 'enter'),
  surface('startup', 'ambient-light', 'mount', '.activity-atmosphere', 900, 'inOut'),
  surface('startup', 'sidebar-entrance', 'mount', '.navigator', 420, 'enter'),
  surface('startup', 'workspace-reveal', 'mount', '.code-ide', 560, 'enter'),
  surface('startup', 'staggered-chrome', 'mount', '.icon-rail .rail-button', 380, 'enter'),
  surface('startup', 'loading-to-ready', 'mount', '.code-boot', 460, 'standard'),
  surface('startup', 'dashboard-reveal', 'mount', '.starter-grid', 500, 'enter'),
  surface('startup', 'window-maximize', 'state', '.app-shell', 320, 'standard', 'transition'),
  surface('startup', 'window-restore', 'state', '.app-shell', 300, 'standard', 'transition'),
  surface('startup', 'workspace-switch', 'state', '.code-ide', 380, 'standard'),
  surface('startup', 'ai-init-visual', 'mount', '.activity-atmosphere-accent', 900, 'inOut'),
  surface('startup', 'nav-entrance', 'mount', '.panel-tabs button[role="tab"]', 360, 'enter'),
  surface('startup', 'modal-introduce', 'mount', '.model-setup-dialog', 340, 'spring'),
  surface('startup', 'command-center-reveal', 'mount', '.command-overlay .code-palette', 260, 'enter'),
  surface('startup', 'welcome-transition', 'mount', '.auth-screen', 640, 'enter'),
  surface('startup', 'first-project-reveal', 'mount', '.code-landing', 540, 'enter'),
  surface('startup', 'startup-complete', 'state', '.status-strip', 420, 'standard'),
]

// ── B. Sidebar & navigation (20) ─────────────────────────────────────────────
export const NAVIGATION: readonly MotionSurface[] = [
  surface('navigation', 'sidebar-expand', 'toggle', '.navigator', 300, 'spring', 'transition'),
  surface('navigation', 'sidebar-collapse', 'toggle', '.navigator', 240, 'exit', 'transition'),
  surface('navigation', 'nav-item-hover', 'hover', '.rail-button', 140, 'standard', 'transition'),
  surface('navigation', 'nav-active-indicator', 'state', '.rail-button[aria-pressed="true"]', 220, 'spring', 'transition'),
  surface('navigation', 'icon-morph', 'hover', '.rail-button svg', 180, 'spring', 'transition'),
  surface('navigation', 'workspace-switch-row', 'hover', '.code-project-row', 150, 'standard', 'transition'),
  surface('navigation', 'nested-menu-expand', 'toggle', '.code-project-node[open] > summary', 240, 'standard', 'transition'),
  surface('navigation', 'tooltip-entrance', 'hover', '.ap-tooltip', 130, 'enter'),
  surface('navigation', 'tooltip-exit', 'exit', '.ap-tooltip', 100, 'exit'),
  surface('navigation', 'nav-focus-ring', 'focus', '.rail-button:focus-visible', 120, 'standard', 'transition'),
  surface('navigation', 'panel-transition', 'state', '.code-sidebar', 280, 'spring', 'transition'),
  surface('navigation', 'tab-switch', 'state', '.code-tab', 200, 'standard', 'transition'),
  surface('navigation', 'breadcrumb-shift', 'state', '.code-crumb', 180, 'enter'),
  surface('navigation', 'context-menu-appear', 'mount', '.ap-dropdown-surface', 170, 'enter'),
  surface('navigation', 'drag-reorder-hint', 'press', '.code-tab:active', 140, 'standard', 'transition'),
  surface('navigation', 'sidebar-resize-settle', 'state', '.code-sidebar', 260, 'spring', 'transition'),
  surface('navigation', 'notification-pip', 'state', '.ap-rail-badge', 300, 'spring'),
  surface('navigation', 'search-panel-open', 'toggle', '.code-search', 260, 'enter'),
  surface('navigation', 'quick-nav-flash', 'press', '.command-entry', 150, 'standard'),
  surface('navigation', 'panel-dock-slide', 'toggle', '.right-panel', 320, 'spring', 'transition'),
]

// ── C. Code editor & coding experience (30) ──────────────────────────────────
export const EDITOR: readonly MotionSurface[] = [
  surface('editor', 'tab-open', 'mount', '.code-tab', 200, 'enter'),
  surface('editor', 'tab-inactive-fade', 'state', '.code-tab[data-active="false"]', 150, 'exit', 'transition'),
  surface('editor', 'tab-active-indicator', 'state', '.code-tab[data-active="true"]', 200, 'spring', 'transition'),
  surface('editor', 'explorer-expand', 'toggle', '.code-project-hierarchy[open]', 220, 'standard', 'transition'),
  surface('editor', 'file-create', 'mount', '.code-project-file-row', 240, 'enter'),
  surface('editor', 'file-delete-confirm', 'press', '.code-danger-button', 160, 'standard'),
  surface('editor', 'tree-filter-settle', 'mount', '.code-project-hierarchy-body', 180, 'standard'),
  surface('editor', 'minimap-fade', 'hover', '.monaco-minimap', 200, 'standard', 'transition'),
  surface('editor', 'cursor-focus-frame', 'focus', '.code-monaco-host:focus-within', 180, 'standard', 'transition'),
  surface('editor', 'selection-count-chip', 'state', '.code-status-bar', 160, 'spring', 'transition'),
  surface('editor', 'find-panel-slide', 'toggle', '.monaco-editor .find-widget', 220, 'enter'),
  surface('editor', 'search-highlight-in', 'state', '.code-search-hit', 180, 'enter'),
  surface('editor', 'autocomplete-in', 'mount', '.monaco-editor .suggest-widget', 140, 'enter'),
  surface('editor', 'intellisense-transition', 'state', '.monaco-editor .editor-hover', 160, 'standard', 'transition'),
  surface('editor', 'code-action-menu', 'mount', '.code-inline-edit', 200, 'spring'),
  surface('editor', 'hover-doc-reveal', 'hover', '.monaco-editor .markdown-hover', 160, 'standard', 'transition'),
  surface('editor', 'error-indicator-in', 'state', '.code-problems-row[data-severity="error"]', 200, 'enter'),
  surface('editor', 'warning-indicator-in', 'state', '.code-problems-row[data-severity="warning"]', 200, 'enter'),
  surface('editor', 'diagnostic-underline', 'state', '.code-problems-row', 220, 'standard', 'transition'),
  surface('editor', 'code-fold-settle', 'toggle', '.monaco-editor .margin-view-overlays .folding', 140, 'standard', 'transition'),
  surface('editor', 'split-editor-slide', 'toggle', '.code-split-pane', 320, 'spring', 'transition'),
  surface('editor', 'editor-resize-settle', 'state', '.code-editor-surface', 240, 'spring', 'transition'),
  surface('editor', 'breadcrumb-appear', 'mount', '.code-crumb[data-file="true"]', 180, 'enter'),
  surface('editor', 'symbol-nav-jump', 'state', '.code-ai-activity-row', 200, 'standard', 'transition'),
  surface('editor', 'terminal-reveal', 'toggle', '.code-bottom-panel', 300, 'spring', 'transition'),
  surface('editor', 'editor-palette-in', 'mount', '.code-palette', 240, 'enter'),
  surface('editor', 'save-confirm', 'press', '.code-save-button', 140, 'standard', 'transition'),
  surface('editor', 'unsaved-dot', 'state', '.code-tab .code-tab-dirty', 220, 'spring'),
  surface('editor', 'git-change-in', 'state', '.code-git-row', 220, 'enter'),
  surface('editor', 'editor-skeleton', 'mount', '.code-boot', 460, 'standard'),
]

// ── D. AI agent & computer automation (26) ───────────────────────────────────
export const AGENT: readonly MotionSurface[] = [
  surface('agent', 'activation-sequence', 'state', '.code-agent-panel[data-active="true"]', 380, 'spring'),
  surface('agent', 'thinking-visual', 'state', '.code-agent-status[data-state="running"]', 900, 'inOut'),
  surface('agent', 'stream-indicator', 'stream', '.code-agent-stream', 700, 'inOut'),
  surface('agent', 'tool-execution', 'state', '.code-agent-activity-row[data-kind="tool"]', 260, 'enter'),
  surface('agent', 'task-progression', 'state', '.code-agent-plan-item[data-status="running"]', 420, 'inOut'),
  surface('agent', 'task-completion', 'state', '.code-agent-plan-item[data-status="done"]', 320, 'spring'),
  surface('agent', 'status-transition', 'state', '.code-agent-status', 240, 'standard', 'transition'),
  surface('agent', 'multi-agent-pip', 'state', '.code-ai-dock[data-agent-active="true"]', 340, 'spring'),
  surface('agent', 'agent-link-visual', 'stream', '.code-agent-activity-row[data-kind="approval"]', 300, 'inOut'),
  surface('agent', 'planning-phase', 'state', '.code-agent-plan', 320, 'enter'),
  surface('agent', 'execution-phase', 'state', '.code-agent-activity-row[data-kind="file"]', 280, 'enter'),
  surface('agent', 'verification-phase', 'state', '.code-agent-activity-row[data-kind="verify"]', 300, 'enter'),
  surface('agent', 'pause-settle', 'state', '.code-agent-status[data-state="paused"]', 260, 'standard', 'transition'),
  surface('agent', 'cancel-dissolve', 'state', '.code-agent-panel[data-state="stopped"]', 280, 'exit'),
  surface('agent', 'computer-use-live', 'state', '.computer-nav-item[aria-current="true"]', 320, 'spring', 'transition'),
  surface('agent', 'browser-progress', 'stream', '.code-agent-activity-row[data-kind="search"]', 600, 'inOut'),
  surface('agent', 'screenshot-flash', 'state', '.code-android-shot img', 240, 'enter'),
  surface('agent', 'engine-live', 'stream', '.computer-engine[data-online="true"]', 500, 'inOut'),
  surface('agent', 'decision-visual', 'state', '.code-agent-activity-row[data-kind="thinking"]', 340, 'inOut'),
  surface('agent', 'tool-call-expand', 'toggle', '.code-tools-row', 200, 'standard', 'transition'),
  surface('agent', 'tool-result-reveal', 'mount', '.code-ai-action-card', 240, 'enter'),
  surface('agent', 'message-entrance', 'mount', '.code-agent-summary', 260, 'enter'),
  surface('agent', 'reasoning-stage-pip', 'state', '.code-agent-activity-icon', 300, 'standard', 'transition'),
  surface('agent', 'queue-shift', 'state', '.code-task-run-row[data-state="queued"]', 240, 'enter'),
  surface('agent', 'background-activity', 'stream', '.activity-atmosphere[data-active="true"]', 4000, 'inOut'),
  surface('agent', 'execution-confirm', 'state', '.code-agent-panel[data-state="completed"]', 360, 'spring'),
]

// ── E. Terminal & developer tools (15) ───────────────────────────────────────
export const TERMINAL: readonly MotionSurface[] = [
  surface('terminal', 'terminal-init', 'mount', '.code-term-instance', 260, 'enter'),
  surface('terminal', 'terminal-tab-switch', 'state', '.code-term-tab', 180, 'standard', 'transition'),
  surface('terminal', 'terminal-expand', 'toggle', '.code-bottom-panel[data-collapsed="false"]', 300, 'spring', 'transition'),
  surface('terminal', 'terminal-collapse', 'toggle', '.code-bottom-panel[data-collapsed="true"]', 240, 'exit', 'transition'),
  surface('terminal', 'command-feedback', 'state', '.code-term-exited-dot', 200, 'standard'),
  surface('terminal', 'process-running', 'stream', '.code-task-run-row[data-state="running"]', 700, 'inOut'),
  surface('terminal', 'process-complete', 'state', '.code-task-run-row[data-state="passed"]', 300, 'spring'),
  surface('terminal', 'error-output-highlight', 'state', '.code-task-run-row[data-state="failed"]', 260, 'standard'),
  surface('terminal', 'terminal-search-in', 'toggle', '.code-term-find', 200, 'enter'),
  surface('terminal', 'split-terminal-in', 'mount', '.code-term-tabs .code-term-tab', 280, 'enter'),
  surface('terminal', 'terminal-resize-settle', 'state', '.code-term-host', 240, 'spring', 'transition'),
  surface('terminal', 'debugger-activate', 'state', '.code-debug-panel[data-active="true"]', 320, 'spring'),
  surface('terminal', 'breakpoint-activate', 'state', '.code-debug-bp-row', 220, 'spring'),
  surface('terminal', 'debugger-paused', 'state', '.code-debug-session[data-state="stopped"]', 280, 'enter'),
  surface('terminal', 'debugger-resumed', 'state', '.code-debug-session[data-state="running"]', 240, 'exit', 'transition'),
]

// ── F. AI chat & response interface (20) ─────────────────────────────────────
export const CHAT: readonly MotionSurface[] = [
  surface('chat', 'message-entrance', 'mount', '.message-row', 260, 'enter'),
  surface('chat', 'stream-visual', 'stream', '.message-row[data-streaming]', 700, 'inOut'),
  surface('chat', 'thinking-indicator', 'state', '.bubble-working', 800, 'inOut'),
  surface('chat', 'code-block-reveal', 'mount', '.code-block', 220, 'enter'),
  surface('chat', 'copy-confirm', 'state', '.code-copy', 320, 'spring'),
  surface('chat', 'section-expand', 'toggle', '.session-switcher', 200, 'standard', 'transition'),
  surface('chat', 'citation-in', 'mount', '.message-time', 200, 'enter'),
  surface('chat', 'tool-call-visual', 'mount', '.message-status', 240, 'enter'),
  surface('chat', 'attachment-upload', 'mount', '.composer-chip', 220, 'spring'),
  surface('chat', 'image-preview-in', 'mount', '.attachment-chips', 260, 'enter'),
  surface('chat', 'action-toolbar-in', 'hover', '.message-row .message-actions', 150, 'standard', 'transition'),
  surface('chat', 'actions-press', 'press', '.message-actions button:active', 120, 'standard', 'transition'),
  surface('chat', 'chat-switch', 'state', '.session-switcher', 220, 'standard', 'transition'),
  surface('chat', 'new-conversation', 'mount', '.composer', 280, 'enter'),
  surface('chat', 'message-edit-focus', 'focus', '.message-edit textarea', 160, 'standard', 'transition'),
  surface('chat', 'response-complete', 'state', '.message-row[data-streaming]', 300, 'spring', 'transition'),
  surface('chat', 'markdown-settle', 'mount', '.markdown-body', 220, 'enter'),
  surface('chat', 'diff-appear', 'mount', '.code-ai-review', 240, 'enter'),
  surface('chat', 'collapsible-open', 'toggle', '.ap-error-details-wrap', 220, 'standard', 'transition'),
  surface('chat', 'scroll-to-latest', 'press', '.jump-latest', 200, 'standard', 'transition'),
]

// ── G. Buttons, cards & micro-interactions (26) ──────────────────────────────
export const MICRO: readonly MotionSurface[] = [
  surface('micro', 'button-hover', 'hover', '.code-primary-button:not(:disabled):hover', 140, 'standard', 'transition'),
  surface('micro', 'button-press', 'press', '.code-primary-button:active', 90, 'standard', 'transition'),
  surface('micro', 'magnetic-attract', 'hover', '.code-android-primary:hover', 160, 'spring', 'transition'),
  surface('micro', 'icon-transition', 'hover', '.code-icon-button:hover svg', 130, 'spring', 'transition'),
  surface('micro', 'card-elevate', 'hover', '.lang-card:hover', 180, 'spring', 'transition'),
  surface('micro', 'card-hover-light', 'hover', '.code-ext-card:hover', 200, 'standard', 'transition'),
  surface('micro', 'toggle-switch', 'state', '.toggle-row input[type="checkbox"]', 180, 'spring', 'transition'),
  surface('micro', 'checkbox-check', 'state', 'input[type="checkbox"]:checked + span', 160, 'spring', 'transition'),
  surface('micro', 'radio-select', 'state', '.ap-radio-box.is-checked', 160, 'spring', 'transition'),
  surface('micro', 'dropdown-appear', 'mount', '.ap-select-pop', 160, 'enter'),
  surface('micro', 'select-menu-transition', 'state', '.ap-select-trigger', 140, 'standard', 'transition'),
  surface('micro', 'input-focus', 'focus', '.code-inline-input:focus-visible', 150, 'standard', 'transition'),
  surface('micro', 'search-expand', 'focus', '.code-project-search:focus-visible', 180, 'spring', 'transition'),
  surface('micro', 'tooltip-kbd-in', 'hover', '.ap-tooltip-kbd', 120, 'enter'),
  surface('micro', 'badge-pop', 'state', '.code-git-badge-untracked', 200, 'spring'),
  surface('micro', 'notification-in', 'mount', '.code-notif', 260, 'enter'),
  surface('micro', 'toast-in', 'mount', '.toast', 280, 'spring'),
  surface('micro', 'progress-fill', 'state', '.lang-progress-bar > span', 400, 'standard', 'transition'),
  surface('micro', 'slider-thumb', 'press', 'input[type="range"]:active::-webkit-slider-thumb', 120, 'spring', 'transition'),
  surface('micro', 'selections-busy', 'state', '.toolchain-selections[aria-busy="true"]', 700, 'linear'),
  surface('micro', 'empty-state-in', 'mount', '.code-tasks-empty', 300, 'enter'),
  surface('micro', 'confirmation-pulse', 'state', '.code-run-config-confirm', 240, 'spring'),
  surface('micro', 'copy-flash', 'press', '.code-copy:active', 120, 'standard', 'transition'),
  surface('micro', 'kbd-feedback', 'press', '.code-palette-kbd', 110, 'standard', 'transition'),
  surface('micro', 'disabled-settle', 'state', '.code-primary-button:disabled', 160, 'standard', 'transition'),
  surface('micro', 'focus-glow', 'focus', '.code-text-button:focus-visible', 150, 'standard', 'transition'),
]

// ── H. Project management & file operations (16) ─────────────────────────────
export const FILES: readonly MotionSurface[] = [
  surface('files', 'project-open', 'mount', '.code-workspace-path', 320, 'enter'),
  surface('files', 'project-create', 'mount', '.code-new-project', 340, 'spring'),
  surface('files', 'project-switch-fade', 'state', '.code-monaco-host', 260, 'standard', 'transition'),
  surface('files', 'project-card-hover', 'hover', '.code-recent-row:hover', 160, 'standard', 'transition'),
  surface('files', 'folder-expand', 'toggle', '.code-project-node[open]', 200, 'standard', 'transition'),
  surface('files', 'folder-collapse', 'toggle', '.code-project-node:not([open])', 170, 'exit', 'transition'),
  surface('files', 'tree-row-select', 'state', '.code-project-file[aria-current="true"]', 150, 'standard', 'transition'),
  surface('files', 'file-create-in', 'mount', '.code-project-file-row', 240, 'spring'),
  surface('files', 'solution-expand', 'toggle', '.code-project-solution[open]', 240, 'standard', 'transition'),
  surface('files', 'tree-search-focus', 'focus', '.code-project-hierarchy input:focus-visible', 180, 'standard', 'transition'),
  surface('files', 'file-upload-in', 'mount', '.attachment-chip', 240, 'spring'),
  surface('files', 'download-feedback', 'state', '.code-android-output-pre', 300, 'standard', 'transition'),
  surface('files', 'project-init-progress', 'stream', '.code-task-run-row[data-state="running"] .code-task-run-label', 800, 'inOut'),
  surface('files', 'build-progress', 'stream', '.code-project-readiness[data-level="configuring"]', 600, 'inOut'),
  surface('files', 'build-complete', 'state', '.code-project-readiness[data-level="ready"]', 340, 'spring'),
  surface('files', 'library-refresh', 'mount', '.code-project-list', 260, 'enter'),
]

// ── I. Settings, modals & preferences (15) ───────────────────────────────────
export const SETTINGS: readonly MotionSurface[] = [
  surface('settings', 'panel-entrance', 'mount', '.ap-settings-body', 300, 'enter'),
  surface('settings', 'section-reveal', 'mount', '.ap-set-section', 220, 'standard'),
  surface('settings', 'modal-entrance', 'mount', '.trustflow-dialog', 300, 'spring'),
  surface('settings', 'modal-exit', 'exit', '.trustflow-backdrop', 200, 'exit'),
  surface('settings', 'dialog-transition', 'mount', '.code-dialog', 260, 'spring'),
  surface('settings', 'theme-switch', 'state', ':root[data-theme]', 280, 'standard', 'transition'),
  surface('settings', 'preference-toggle', 'state', '.settings-field input[type="checkbox"]', 170, 'spring', 'transition'),
  surface('settings', 'api-config-feedback', 'mount', '.provider-preview-status', 320, 'spring'),
  surface('settings', 'auth-transition', 'state', '.auth-screen[data-mode]', 320, 'standard', 'transition'),
  surface('settings', 'profile-menu-in', 'mount', '.code-topbar-profile', 220, 'enter'),
  surface('settings', 'account-switch', 'state', '.auth-tabs button[data-active="true"]', 200, 'standard', 'transition'),
  surface('settings', 'confirmation-dialog', 'mount', '.schedule-dialog', 260, 'spring'),
  surface('settings', 'shortcut-panel-in', 'mount', '.shortcut-sheet', 280, 'enter'),
  surface('settings', 'advanced-expand', 'toggle', '.env-raw-notes[open]', 220, 'standard', 'transition'),
  surface('settings', 'save-confirmation', 'state', '.code-settings-save-state', 360, 'spring'),
]

// ── J. Ambient & premium visual details (16) ─────────────────────────────────
export const AMBIENT: readonly MotionSurface[] = [
  surface('ambient', 'background-drift', 'state', '.activity-atmosphere-accent', 4000, 'inOut'),
  surface('ambient', 'gradient-shift', 'state', '.app-shell', 3600, 'inOut'),
  surface('ambient', 'workspace-indicator', 'state', '.code-activity-bar[data-workspace-kind="android"]', 300, 'spring', 'transition'),
  surface('ambient', 'status-activity', 'stream', '.status-strip[data-online="true"]', 900, 'inOut'),
  surface('ambient', 'connection-transition', 'state', '.status-env-chip', 260, 'standard', 'transition'),
  surface('ambient', 'network-feedback', 'stream', '.status-env-chip[data-tone]', 500, 'inOut'),
  surface('ambient', 'focus-mode', 'toggle', '.ap-shell[data-focus="true"]', 340, 'standard', 'transition'),
  surface('ambient', 'panel-depth', 'state', '.right-panel', 280, 'spring', 'transition'),
  surface('ambient', 'separator-breathe', 'state', '.code-section-label', 3200, 'inOut'),
  surface('ambient', 'blur-transition', 'state', '.code-palette-overlay', 240, 'standard', 'transition'),
  surface('ambient', 'floating-indicator', 'mount', '.code-window-count', 280, 'spring'),
  surface('ambient', 'active-task-indicator', 'state', '.code-agent-btn-stop', 320, 'spring'),
  surface('ambient', 'live-coding-status', 'stream', '.code-ai-cursor', 800, 'inOut'),
  surface('ambient', 'atmosphere-transition', 'state', '.activity-atmosphere[data-variant] .activity-atmosphere-accent', 900, 'inOut', 'transition'),
  surface('ambient', 'idle-ease', 'state', '.activity-atmosphere:not([data-active="true"])', 1200, 'inOut', 'transition'),
  surface('ambient', 'depth-shadow', 'hover', '.right-panel:hover', 260, 'spring', 'transition'),
]

/** Every wired animation, in request order A→J. Unique ids enforced by tests. */
export const MOTION_SURFACES: readonly MotionSurface[] = [
  ...STARTUP, ...NAVIGATION, ...EDITOR, ...AGENT, ...TERMINAL,
  ...CHAT, ...MICRO, ...FILES, ...SETTINGS, ...AMBIENT,
]

/** CSS class for one surface: `startup.shell-materialize` → `ms-startup-shell-materialize`. */
export function surfaceClass(id: string): string {
  return `ms-${id.replaceAll('.', '-')}`
}

/** Duration bounds from the motion-design timing table (PRD-aligned). */
export const DURATION_BOUNDS = { min: 90, max: 4000 } as const

export function validateSurfaces(surfaces: readonly MotionSurface[]): string[] {
  const errors: string[] = []
  const seen = new Set<string>()
  for (const item of surfaces) {
    if (seen.has(item.id)) errors.push(`duplicate id: ${item.id}`)
    seen.add(item.id)
    if (item.durationMs < DURATION_BOUNDS.min || item.durationMs > DURATION_BOUNDS.max) {
      errors.push(`${item.id}: duration ${item.durationMs}ms outside ${DURATION_BOUNDS.min}–${DURATION_BOUNDS.max}`)
    }
    if (!MOTION_CATEGORIES.includes(item.category)) errors.push(`${item.id}: unknown category`)
    if (!/^\.(?:[a-z-]+)|^(?:html|details|input|:root)|^\[/u.test(item.target)) {
      errors.push(`${item.id}: target must be a concrete renderer selector`)
    }
  }
  return errors
}

/** CSS pieces for one surface, used by the generated suite and the drift test. */
export function surfaceCssDeclarations(item: MotionSurface): string {
  const ease = item.easing === 'spring' ? cssEase('standard') : cssEase(item.easing)
  return item.kind === 'transition'
    ? `transition: ${item.durationMs}ms ${ease};`
    : `animation-duration: ${item.durationMs}ms; animation-timing-function: ${ease};`
}
