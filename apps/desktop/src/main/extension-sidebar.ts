export type SidebarView = {id: string; title: string; actions?: string[]}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

// Only translate display strings. Never rewrite identifiers, paths, commands
// or context expressions using strings supplied by a language file.
export function publisherLabel(value: unknown, messages?: unknown): string {
  const raw = typeof value === 'string' ? value : record(value).value
  if (typeof raw !== 'string') return ''
  const token = /^%([^%]+)%$/u.exec(raw.trim())
  if (!token) return label(raw)
  const source = record(messages)
  if (!Object.hasOwn(source,token[1]!)) return ''
  const item = source[token[1]!]
  return label(typeof item === 'string' ? item : record(item).message)
}

function label(value: unknown): string {
  return typeof value === 'string' && !value.trim().startsWith('%') ? value.trim().slice(0, 100) : ''
}

export function containerIcon(contributions: unknown, viewId: string | undefined): string | undefined {
  if (!viewId) return
  const c = record(contributions)
  const groups = record(c.views)
  for (const list of Object.values(record(c.viewsContainers))) {
    if (!Array.isArray(list)) continue
    for (const item of list) {
      const {id,icon} = record(item)
      if (typeof id !== 'string' || typeof icon !== 'string') continue
      const views = groups[id]
      if (Array.isArray(views) && views.some(v => record(v).id === viewId)) return icon
    }
  }
}

// The right dock is for publisher-owned webview containers. Explorer trees,
// editor commands and custom editors keep their existing launch surfaces.
export function sidebarViews(contributions: unknown, fallback: string, messages?: unknown): SidebarView[] {
  const c = record(contributions)
  const containers = record(c.viewsContainers)
  const groups = record(c.views)
  const reserved = new Set(Array.isArray(c.commands) ? c.commands.map(v => record(v).command) : [])
  const views = new Map<string, SidebarView>()
  for (const location of ['activitybar', 'secondarySidebar', 'auxiliarybar']) {
    const entries = containers[location]
    if (!Array.isArray(entries)) continue
    for (const item of entries) {
      const container = record(item)
      if (typeof container.id !== 'string' || !Object.hasOwn(groups, container.id)) continue
      const group = groups[container.id]
      if (!Array.isArray(group)) continue
      for (const entry of group) {
        const {id, name, type} = record(entry)
        if (type !== 'webview' || typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/.test(id)) continue
        if (reserved.has(id + '.focus') || views.has(id)) continue
        const title = publisherLabel(container.title,messages) || label(fallback) || id
        const detail = publisherLabel(name,messages)
        const actions = viewActions(c, id, messages)
        views.set(id, {id, ...(actions.length ? {actions} : {}), title: detail && title !== detail ? title + ' · ' + detail : title})
      }
    }
  }
  return [...views.values()]
}

// Only mirror actions the publisher places on this view. The running
// workbench still evaluates context keys, visibility and enabled state.
export function viewActions(contributions: unknown, viewId: string, messages?: unknown): string[] {
  const c = record(contributions)
  const entries = record(c.menus)['view/title']
  if (!Array.isArray(entries) || !Array.isArray(c.commands)) return []
  const titles = new Map<string, string>()
  for (const item of c.commands) {
    const {command, title} = record(item)
    if (typeof command === 'string' && !command.startsWith('_')) {
      titles.set(command, publisherLabel(title,messages))
    }
  }
  const result = new Set<string>()
  for (const entry of entries) {
    const {command, when, group} = record(entry)
    if (typeof command !== 'string' || typeof when !== 'string' || typeof group !== 'string') continue
    if (group.split('@')[0] !== 'navigation') continue
    const match = /^\s*view\s*==\s*['"]?([A-Za-z0-9_.-]+)['"]?\s*(?:&&|$)/.exec(when)
    const title = titles.get(command)
    if (title && match?.[1] === viewId) result.add(title)
  }
  return [...result]
}
