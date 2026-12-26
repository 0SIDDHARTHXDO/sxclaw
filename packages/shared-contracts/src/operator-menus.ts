import { operatorMenuData } from './operator-menu-data'

export const desktopApps = ['Writer', 'Calc', 'Impress', 'Draw'] as const
export type DesktopMenu = readonly [app: string, section: string, action: string]
export const desktopMenuCount = operatorMenuData.length

export function menuTask([app, section, name]: DesktopMenu) {
  return 'In LibreOffice ' + app + ', use ' + section + ' › ' + name +
    '. Confirm the selection first and verify the result.'
}
let templates: Map<string, DesktopMenu> | undefined
export function selectedMenu(task: string) {
  if (!task.startsWith('In LibreOffice ')) return
  templates ??= new Map(operatorMenuData.map(row => [menuTask(row), row]))
  return templates.get(task.trim())
}

const simplify = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const words = (value: string) => simplify(value).split(' ').filter(Boolean)
type Entry = { menu: DesktopMenu; name: string; path: string; all: string }
let index: Entry[] | undefined
function entries() {
  return index ??= operatorMenuData.map(menu => ({
    menu, name: simplify(menu[2]), path: simplify(menu[1]), all: simplify(menu.join(' '))
  }))
}

// The UI is a browser. Unmatched queries return an empty list and never launch anything.
export function browseDesktopMenus(app: string, query: string) {
  const terms = words(query.slice(0, 140))
  const phrase = terms.join(' ')
  const results = entries().filter(entry =>
    (!app || entry.menu[0] === app) && terms.every(term => entry.all.includes(term)))
  if (phrase) {
    const rank = (item: Entry) => item.name === phrase ? 3 : item.name.startsWith(phrase) ? 2 : item.name.includes(phrase) ? 1 : 0
    results.sort((a, b) => rank(b) - rank(a))
  }
  return results.map(entry => entry.menu)
}

// The operator is more conservative than the picker. Require a named app and a
// specific action, then return only the matching local label, never user text.
export function desktopHints(goal: string): DesktopMenu[] {
  const exactTask = selectedMenu(goal)
  if (exactTask) return [exactTask]
  const normalized = ' ' + simplify(goal.slice(0, 4000)) + ' '
  const apps = desktopApps.filter(app => normalized.includes(' libreoffice ' + app.toLowerCase() + ' '))
  if (apps.length !== 1) return []
  const terms = new Set(words(normalized))
  const scores: { menu: DesktopMenu; score: number }[] = []
  for (const { menu, name, path } of entries()) {
    if (menu[0] !== apps[0] || !name) continue
    const parts = name.split(' ')
    const exact = normalized.includes(' ' + name + ' ')
    const context = normalized.includes(' ' + path + ' ')
    if (parts.length === 1 && !context && (name.length < 5 || /^(?:about|insert|format|draw|table|tools|first|sheet|options|change|document|image|style|field|slide|help|select|writer|impress)$/.test(name))) continue
    if (!exact && (parts.length < 2 || parts.some(term => !terms.has(term)))) continue
    scores.push({ menu, score: (context ? 20 : 0) + (exact ? 10 : 0) + parts.length })
  }
  scores.sort((a, b) => b.score - a.score)
  return scores.filter(item => item.score === scores[0]?.score).slice(0, 2).map(item => item.menu)
}

// A successful click alone is never evidence that a document changed.
export function menuCheck([app, section, name]: DesktopMenu): string {
  const action = section + ' ' + name
  if (/\bfreeze\b/i.test(action)) return 'Scroll once to check the pinned headers, then restore the view'
  if (/\bsort\b/i.test(action)) return 'Verify the order, header and row count with related columns intact'
  if (/\bfilter\b/i.test(action)) return 'Check the filter indicator and a sample of visible rows'
  if (/\bpivot\b/i.test(action)) return 'Compare the pivot totals with the source range'
  if (/\b(chart|graph)\b/i.test(action)) return 'Check the displayed series, axes and source range'
  if (/export|save a copy|save as/i.test(action)) return 'Verify the new file opens and the original is intact'
  if (/track changes/i.test(action)) return 'Check the revision list and the selected change'
  if (/find|replace/i.test(name)) return 'Check the match count and review one changed example'
  if (/slide|transition|animation/i.test(action)) return 'Check the preview for the selected slide'
  if (/align|arrange|rotate|flip|position/i.test(action)) return 'Check the object bounds and alignment on the canvas'
  if (/format|font|styles?/i.test(action)) return 'Check the formatting on the selected content'
  if (/insert|duplicate/i.test(action)) return 'Check the new item and confirm it appears only once'
  if (/^view\b/i.test(section)) return 'Check the active view and the selected option'
  if (app === 'Calc') return 'Check the affected cells and verify the surrounding data'
  if (app === 'Writer') return 'Review the selected passage and page layout'
  return 'Inspect the selected object and its preview'
}
