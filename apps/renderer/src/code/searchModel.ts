import type { CodeSearchHit } from '@openassist/shared-contracts'

export const SEARCH_ROW_HEIGHT = 26
export const SEARCH_VIEWPORT_HEIGHT = 420
export const SEARCH_OVERSCAN = 8

export type SearchResultRow =
  | { readonly kind: 'file'; readonly file: string }
  | { readonly kind: 'hit'; readonly file: string; readonly hit: CodeSearchHit; readonly index: number }

/** Flatten grouped search hits into the stable row order used by the virtual viewport. */
export function flattenSearchRows(hits: readonly CodeSearchHit[]): SearchResultRow[] {
  const grouped = new Map<string, CodeSearchHit[]>()
  for (const hit of hits) {
    const fileHits = grouped.get(hit.file)
    if (fileHits === undefined) grouped.set(hit.file, [hit])
    else fileHits.push(hit)
  }
  const rows: SearchResultRow[] = []
  for (const [file, fileHits] of grouped) {
    rows.push({ kind: 'file', file })
    fileHits.forEach((hit, index) => rows.push({ kind: 'hit', file, hit, index }))
  }
  return rows
}

export function visibleSearchRows(total: number, scrollTop: number, viewportHeight = SEARCH_VIEWPORT_HEIGHT): { start: number; end: number } {
  if (total <= 0) return { start: 0, end: 0 }
  const first = Math.max(0, Math.floor(Math.max(0, scrollTop) / SEARCH_ROW_HEIGHT) - SEARCH_OVERSCAN)
  const last = Math.min(total, Math.ceil((Math.max(0, scrollTop) + viewportHeight) / SEARCH_ROW_HEIGHT) + SEARCH_OVERSCAN)
  return { start: first, end: Math.max(first, last) }
}
