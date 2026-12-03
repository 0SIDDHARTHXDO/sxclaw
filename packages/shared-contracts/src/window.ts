/**
 * Multi-window contracts (Session H).
 *
 * A window is identified by a stable id minted by main and persisted with its
 * workspace. The renderer never supplies a window id for authorization: every
 * operation resolves the caller from the IPC sender's webContents, and the
 * window id in these payloads is display/focus data only.
 */

import { z } from 'zod'
import { workspaceSchema } from './tools'

export const windowInfoSchema = z.object({
  id: z.uuid(),
  workspace: workspaceSchema.nullable(),
  title: z.string().min(1).max(255),
  focused: z.boolean(),
  createdAt: z.number().int().nonnegative(),
  lastActiveAt: z.number().int().nonnegative()
}).strict()
export type WindowInfo = z.infer<typeof windowInfoSchema>

export const windowListSchema = z.object({
  windows: z.array(windowInfoSchema).max(16),
  /** The window that asked. Derived from the sender, never from an input field. */
  currentWindowId: z.uuid()
}).strict()
export type WindowList = z.infer<typeof windowListSchema>

export const windowOpenInputSchema = z.object({
  /** Absolute project folder; main validates it is a real directory. */
  path: z.string().min(1).max(4_096)
}).strict()
export type WindowOpenInput = z.infer<typeof windowOpenInputSchema>

export const windowOpenResultSchema = z.object({
  /** False when the same project was already open and that window was focused. */
  opened: z.boolean(),
  focusedExisting: z.boolean(),
  window: windowInfoSchema
}).strict()
export type WindowOpenResult = z.infer<typeof windowOpenResultSchema>

export const windowFocusInputSchema = z.object({ windowId: z.uuid() }).strict()
export type WindowFocusInput = z.infer<typeof windowFocusInputSchema>

export const windowRevealInputSchema = z.object({ path: z.string().min(1).max(4_096) }).strict()
export type WindowRevealInput = z.infer<typeof windowRevealInputSchema>

/** Main asks the renderer whether the window may close. */
export const windowCloseRequestSchema = z.object({
  requestId: z.uuid(),
  windowId: z.uuid()
}).strict()
export type WindowCloseRequest = z.infer<typeof windowCloseRequestSchema>

/** The renderer reports its real unsaved count for that request. */
export const windowCloseStateInputSchema = z.object({
  requestId: z.uuid(),
  dirtyCount: z.number().int().min(0).max(10_000)
}).strict()
export type WindowCloseStateInput = z.infer<typeof windowCloseStateInputSchema>

/** Main asks the renderer to save every dirty editor before a close/quit. */
export const windowSaveAllRequestSchema = z.object({
  requestId: z.uuid(),
  windowId: z.uuid()
}).strict()
export type WindowSaveAllRequest = z.infer<typeof windowSaveAllRequestSchema>

export const windowSaveAllResultInputSchema = z.object({
  requestId: z.uuid(),
  saved: z.array(z.string().max(4_096)).max(100),
  failed: z.array(z.object({
    path: z.string().max(4_096),
    message: z.string().max(1_000)
  }).strict()).max(100)
}).strict()
export type WindowSaveAllResultInput = z.infer<typeof windowSaveAllResultInputSchema>

/** Broadcast whenever one window opens/closes/changes project or focus. */
export const windowEventSchema = z.object({
  type: z.literal('state'),
  windows: z.array(windowInfoSchema).max(16)
}).strict()
export type WindowEvent = z.infer<typeof windowEventSchema>

export const windowListResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: windowListSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type WindowListResult = z.infer<typeof windowListResultSchema>

export const windowOpenResultEnvelopeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: windowOpenResultSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type WindowOpenResultEnvelope = z.infer<typeof windowOpenResultEnvelopeSchema>

export const windowMutationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({}).strict() }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type WindowMutationResult = z.infer<typeof windowMutationResultSchema>
