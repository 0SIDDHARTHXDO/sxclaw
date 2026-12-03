/**
 * Command registry for the CODE command palette (FR-CODE-062…065).
 *
 * This module is deliberately PURE — it imports no stores, no React, no DOM.
 * A command's `run` is a plain callback the caller supplies through
 * `CommandContext`, so the registry (and its fuzzy matcher) can be unit-tested
 * in isolation, and the palette component owns all the real wiring.
 *
 * The matcher is a case-insensitive subsequence scorer: every query character
 * must appear in order, consecutive runs and word-boundary hits score higher,
 * and the matched character indices come back so the UI can bold them.
 */

import type { en } from '../locales/en'

type LocalizedText = Record<keyof typeof en, string>

export interface CodeCommand {
  /** Stable id, also used as the option's DOM id in the palette. */
  readonly id: string
  /** Localized, user-facing label. */
  readonly title: string
  /** Localized category, shown as a muted prefix/badge and matched against. */
  readonly category: string
  /** Optional keybinding hint (already display-formatted, e.g. "Ctrl+S"). */
  readonly keybinding?: string
  /** Performs the command. The palette closes itself after calling this. */
  readonly run: () => void
  /**
   * When true, the palette stays OPEN after `run` instead of dismissing. For a
   * toggle whose effect isn't otherwise visible (a background system pref), this
   * lets the row's own label flip Enable↔Disable in place as the live
   * confirmation that it worked ("Done means verified", §62 law 6). The CODE
   * palette ignores this hint; only the shell Command Line honours it.
   */
  readonly keepOpen?: boolean
}

export interface CommandMatch {
  readonly command: CodeCommand
  /** Score; higher is a better match. Only meaningful when a query is set. */
  readonly score: number
  /** Indices into `${category} ${title}` (the haystack) that matched. */
  readonly positions: readonly number[]
}

/**
 * The callbacks + flags the palette hands to `buildCodeCommands`. Every field
 * is a real action bound to a store; the flags gate which commands exist.
 */
export interface CommandContext {
  readonly hasWorkspace: boolean
  readonly hasActiveTab: boolean
  readonly showExplorer: () => void
  readonly showSearch: () => void
  readonly showSourceControl: () => void
  readonly showDebug: () => void
  readonly toggleSidebar: () => void
  readonly toggleBottom: () => void
  readonly toggleAIDock: () => void
  readonly showTerminal: () => void
  readonly showProblems: () => void
  readonly showTasks: () => void
  readonly openFolder: () => void
  readonly closeFolder: () => void
  readonly saveActiveFile: () => void
  readonly closeActiveTab: () => void
  readonly openSettings: () => void
  readonly reviewChanges: () => void
  readonly startOrContinueDebug: () => void
  readonly stopDebug: () => void
  readonly stepOver: () => void
  readonly stepInto: () => void
  readonly stepOut: () => void
  /** Toggle a breakpoint on the active editor's cursor line (needs an open tab). */
  readonly toggleBreakpoint: () => void
  readonly clearBreakpoints: () => void
}

/**
 * Case-insensitive subsequence match. Returns null when `query` is not a
 * subsequence of `haystack`; otherwise a score and the matched indices.
 * An empty query matches everything with a neutral score.
 */
export const fuzzyMatch = (
  query: string,
  haystack: string
): { readonly score: number; readonly positions: readonly number[] } | null => {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0) return { score: 0, positions: [] }

  const hay = haystack.toLowerCase()
  const positions: number[] = []
  let score = 0
  let hayIndex = 0
  let previousMatch = -2

  for (const char of needle) {
    // Skip spaces in the query — they are word separators, not literals.
    if (char === ' ') continue
    let found = -1
    for (let index = hayIndex; index < hay.length; index += 1) {
      if (hay[index] === char) {
        found = index
        break
      }
    }
    if (found === -1) return null

    // Reward consecutive matches and matches at a word boundary (start of the
    // string, or right after a space / separator), which is what makes typing
    // initials — "sf" for "Save File" — rank above scattered hits.
    if (found === previousMatch + 1) score += 8
    const preceding = found === 0 ? ' ' : hay[found - 1] ?? ''
    if (preceding === ' ' || preceding === ':' || preceding === '-' || preceding === '/') score += 6
    if (found === 0) score += 4
    // A closer match (fewer skipped characters) is slightly better.
    score += Math.max(0, 3 - (found - hayIndex))

    positions.push(found)
    previousMatch = found
    hayIndex = found + 1
  }

  // Prefer shorter haystacks when scores otherwise tie (a tighter label wins).
  score -= Math.floor(hay.length / 40)
  return { score, positions }
}

/**
 * Filters + ranks commands against a query. With no query the input order is
 * preserved (already grouped by category by `buildCodeCommands`); with a query
 * only matches survive, best score first, ties broken by title for stability.
 */
export const filterCommands = (
  commands: readonly CodeCommand[],
  query: string
): readonly CommandMatch[] => {
  const trimmed = query.trim()
  if (trimmed.length === 0) {
    return commands.map((command) => ({ command, score: 0, positions: [] }))
  }
  const matches: CommandMatch[] = []
  for (const command of commands) {
    const haystack = `${command.category} ${command.title}`
    const result = fuzzyMatch(trimmed, haystack)
    if (result !== null) {
      matches.push({ command, score: result.score, positions: result.positions })
    }
  }
  matches.sort((a, b) => (b.score - a.score) || a.command.title.localeCompare(b.command.title))
  return matches
}

/**
 * Builds the concrete command list. Workspace-scoped commands are omitted
 * entirely when no folder is open (so the palette never offers a dead action),
 * and tab-scoped commands only appear when a tab is active.
 */
export const buildCodeCommands = (
  text: LocalizedText,
  ctx: CommandContext
): readonly CodeCommand[] => {
  const view = text.codeCmdCategoryView
  const file = text.codeCmdCategoryFile
  const panel = text.codeCmdCategoryPanel
  const scm = text.codeCmdCategoryScm
  const debug = text.codeCmdCategoryDebug

  const commands: CodeCommand[] = []

  // Always available — even on the landing surface with no folder open.
  commands.push({ id: 'file.openFolder', title: text.codeCmdOpenFolder, category: file, run: ctx.openFolder })
  commands.push({ id: 'prefs.openSettings', title: text.codeCmdOpenSettings, category: file, keybinding: 'Ctrl+,', run: ctx.openSettings })

  if (!ctx.hasWorkspace) return commands

  commands.push({ id: 'view.explorer', title: text.codeCmdShowExplorer, category: view, run: ctx.showExplorer })
  commands.push({ id: 'view.search', title: text.codeCmdShowSearch, category: view, run: ctx.showSearch })
  commands.push({ id: 'view.sourceControl', title: text.codeCmdShowSourceControl, category: view, run: ctx.showSourceControl })
  commands.push({ id: 'view.debug', title: text.codeCmdShowDebug, category: view, run: ctx.showDebug })
  commands.push({ id: 'view.toggleSidebar', title: text.codeCmdToggleSidebar, category: view, run: ctx.toggleSidebar })
  commands.push({ id: 'view.toggleBottom', title: text.codeCmdToggleBottom, category: view, keybinding: 'Ctrl+`', run: ctx.toggleBottom })
  commands.push({ id: 'view.toggleAIDock', title: text.codeCmdToggleAIDock, category: view, keybinding: 'Ctrl+Alt+B', run: ctx.toggleAIDock })
  commands.push({ id: 'panel.terminal', title: text.codeCmdShowTerminal, category: panel, run: ctx.showTerminal })
  commands.push({ id: 'panel.problems', title: text.codeCmdShowProblems, category: panel, run: ctx.showProblems })
  commands.push({ id: 'panel.tasks', title: text.codeCmdShowTasks, category: panel, run: ctx.showTasks })
  commands.push({ id: 'scm.review', title: text.codeCmdReviewChanges, category: scm, keybinding: 'Ctrl+Shift+C', run: ctx.reviewChanges })

  // Run & debug. F5/F10/F11 are Monaco editor actions too (see CodeEditorHost);
  // the palette entries carry the same hints and route through the same store
  // helpers, so there is one start/step/stop path regardless of entry point.
  commands.push({ id: 'debug.start', title: text.codeCmdDebugStart, category: debug, keybinding: 'F5', run: ctx.startOrContinueDebug })
  commands.push({ id: 'debug.stop', title: text.codeCmdDebugStop, category: debug, keybinding: 'Shift+F5', run: ctx.stopDebug })
  commands.push({ id: 'debug.stepOver', title: text.codeCmdDebugStepOver, category: debug, keybinding: 'F10', run: ctx.stepOver })
  commands.push({ id: 'debug.stepInto', title: text.codeCmdDebugStepInto, category: debug, keybinding: 'F11', run: ctx.stepInto })
  commands.push({ id: 'debug.stepOut', title: text.codeCmdDebugStepOut, category: debug, keybinding: 'Shift+F11', run: ctx.stepOut })
  commands.push({ id: 'debug.clearBreakpoints', title: text.codeCmdDebugClearBreakpoints, category: debug, run: ctx.clearBreakpoints })

  if (ctx.hasActiveTab) {
    commands.push({ id: 'file.save', title: text.codeCmdSaveFile, category: file, keybinding: 'Ctrl+S', run: ctx.saveActiveFile })
    commands.push({ id: 'file.closeTab', title: text.codeCmdCloseTab, category: file, run: ctx.closeActiveTab })
    // Toggle-at-cursor needs an editor with a cursor, so it's tab-scoped.
    commands.push({ id: 'debug.toggleBreakpoint', title: text.codeCmdDebugToggleBreakpoint, category: debug, keybinding: 'F9', run: ctx.toggleBreakpoint })
  }

  commands.push({ id: 'file.closeFolder', title: text.codeCmdCloseFolder, category: file, run: ctx.closeFolder })

  return commands
}
