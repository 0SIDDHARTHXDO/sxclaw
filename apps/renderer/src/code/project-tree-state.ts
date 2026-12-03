import { z } from 'zod'

export const projectTreeStateSchema = z.object({
  open: z.boolean().default(false),
  expanded: z.record(z.string().max(2048), z.boolean()).default({}),
  selected: z.string().max(2048).nullable().default(null),
  filter: z.string().max(256).default(''),
  scrollTop: z.number().finite().min(0).max(10000000).default(0)
}).strict().refine((state) => Object.keys(state.expanded).length <= 2048, 'Too many saved tree nodes')
export type ProjectTreeState = z.infer<typeof projectTreeStateSchema>
export const projectTreeNodeId = (...identity: string[]): string => JSON.stringify(identity)
export const projectTreeStorageKey = (workspace: string): string => `sxclaw.project-tree.v2:${workspace.replace(/\\/gu, '/')}`
export const emptyProjectTreeState = (): ProjectTreeState => projectTreeStateSchema.parse({})
export interface TreeStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export function loadProjectTreeState(storage: TreeStorage, workspace: string): ProjectTreeState {
  try {
    const raw = storage.getItem(projectTreeStorageKey(workspace))
    if (raw !== null && raw.length < 600000) {
      const parsed = projectTreeStateSchema.safeParse(JSON.parse(raw))
      if (parsed.success) return parsed.data
    }
    return { ...emptyProjectTreeState(), open: storage.getItem(`sxclaw.project-hierarchy.open:${workspace}`) === '1' }
  } catch { return emptyProjectTreeState() }
}
export function saveProjectTreeState(storage: TreeStorage, workspace: string, state: ProjectTreeState): boolean {
  try {
    const validated = projectTreeStateSchema.parse(state)
    storage.setItem(projectTreeStorageKey(workspace), JSON.stringify(validated))
    return true
  } catch { return false }
}
export function setProjectTreeExpanded(state: ProjectTreeState, id: string, expanded: boolean): ProjectTreeState {
  if (id.length > 2048) return state
  if (!Object.hasOwn(state.expanded, id) && Object.keys(state.expanded).length >= 2048) return state
  return { ...state, expanded: { ...state.expanded, [id]: expanded } }
}
export interface ProjectSearchNode {
  readonly id: string
  readonly label: string
  readonly searchText: string
  readonly children?: readonly ProjectSearchNode[]
}
export function matchingProjectNodes(nodes: readonly ProjectSearchNode[], query: string): Set<string> {
  const needle = query.trim().toLocaleLowerCase()
  const visible = new Set<string>()
  const visit = (node: ProjectSearchNode, inherited: boolean): boolean => {
    const own = inherited || needle.length === 0 || node.searchText.includes(needle)
    let descendant = false
    for (const child of node.children ?? []) descendant = visit(child, own) || descendant
    if (own || descendant) visible.add(node.id)
    return own || descendant
  }
  for (const node of nodes) visit(node, false)
  return visible
}
