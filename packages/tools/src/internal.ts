import type { Stats } from 'node:fs'
import { stat } from 'node:fs/promises'
import { ToolError, type ToolDescribeContext, type ToolDescription } from './tool'
import { resolveWorkspacePath, toWorkspaceRelative } from './workspace'

/**
 * Helpers shared by the tool implementations. This module is deliberately not re-exported from
 * `index.ts`: it is an implementation detail, not part of the package API.
 */

export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  const kilobytes = bytes / 1024
  if (kilobytes < 1024) return `${kilobytes.toFixed(1)} KB`
  return `${(kilobytes / 1024).toFixed(1)} MB`
}

export const systemErrorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined

export const isMissingEntry = (error: unknown): boolean => {
  const code = systemErrorCode(error)
  return code === 'ENOENT' || code === 'ENOTDIR'
}

export const statOrUndefined = async (
  absolutePath: string,
  displayPath: string
): Promise<Stats | undefined> => {
  try {
    return await stat(absolutePath)
  } catch (error) {
    if (isMissingEntry(error)) return undefined
    throw new ToolError('IO_ERROR', `${displayPath} could not be inspected`)
  }
}

export const statOrNotFound = async (absolutePath: string, displayPath: string): Promise<Stats> => {
  const stats = await statOrUndefined(absolutePath, displayPath)
  if (stats === undefined) throw new ToolError('NOT_FOUND', `${displayPath} does not exist`)
  return stats
}

export interface ResolvedTarget {
  readonly absolutePath: string
  readonly displayPath: string
}

export const resolveTarget = (
  context: ToolDescribeContext,
  requestedPath: string | undefined
): ResolvedTarget => {
  const absolutePath = resolveWorkspacePath(context.workspaceRoot, requestedPath ?? '.')
  return { absolutePath, displayPath: toWorkspaceRelative(context.workspaceRoot, absolutePath) }
}

export const describeTarget = (
  title: string,
  detail: (displayPath: string) => string,
  context: ToolDescribeContext,
  requestedPath: string | undefined
): ToolDescription => {
  const target = resolveTarget(context, requestedPath)
  return { title, detail: detail(target.displayPath), paths: [target.absolutePath] }
}

export interface BoundedText {
  readonly text: string
  readonly truncated: boolean
  /** Length of the input before bounding, in UTF-16 code units. */
  readonly originalLength: number
}

/**
 * Caps model-facing text at a character budget. Truncation is always reported so the model can
 * never mistake a clipped document for a complete one.
 */
export const boundCharacters = (text: string, maxCharacters: number): BoundedText => {
  if (text.length <= maxCharacters) {
    return { text, truncated: false, originalLength: text.length }
  }
  return {
    text: text.slice(0, maxCharacters),
    truncated: true,
    originalLength: text.length
  }
}

export const withTruncationNotice = (bounded: BoundedText, noun: string): string =>
  bounded.truncated
    ? `${bounded.text}\n… ${noun} truncated at ${bounded.text.length} of ${bounded.originalLength} characters`
    : bounded.text

/** Collapses arbitrary text to a single line, for list renderings that must stay scannable. */
export const toSingleLine = (text: string, maxCharacters: number): string => {
  const collapsed = text.replace(/\s+/gu, ' ').trim()
  if (collapsed.length <= maxCharacters) return collapsed
  return `${collapsed.slice(0, Math.max(0, maxCharacters - 1))}…`
}
