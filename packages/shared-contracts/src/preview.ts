/**
 * Static preview contracts (Milestone 29).
 *
 * One tiny surface: start/stop/read the preview and receive state pushes. There is
 * deliberately no way to pass a port range, a host, or a serve path from the
 * renderer beyond a workspace-relative directory — the server binds loopback and
 * confines everything to the active workspace on its own.
 */

import { z } from 'zod'

export const previewStatusSchema = z.enum(['stopped', 'running', 'failed'])

export const previewStateSchema = z.object({
  status: previewStatusSchema,
  /** `http://127.0.0.1:<port>/` while running; null otherwise. */
  url: z.string().max(300).nullable(),
  port: z.number().int().nonnegative().nullable(),
  /** Absolute directory being served (null when stopped). */
  root: z.string().max(1_024).nullable(),
  /** Why it is not running, when it failed. */
  error: z.string().max(500).nullable()
}).strict()

export const previewStartInputSchema = z.object({
  /** Workspace-relative folder to serve; omitted = the workspace root. */
  directory: z.string().max(512).optional()
}).strict()

export type PreviewStatus = z.infer<typeof previewStatusSchema>
export type PreviewState = z.infer<typeof previewStateSchema>
export type PreviewStartInput = z.infer<typeof previewStartInputSchema>

export const previewPointSchema = z.object({
  x: z.number().int().min(0).max(32767),
  y: z.number().int().min(0).max(32767)
}).strict()
export const previewElementSchema = z.object({
  selector: z.string().max(240).regex(/^[a-z][\w-]*(?:#[a-zA-Z][\w-]*|:nth-child\(\d+\))?(?: > [a-z][\w-]*(?:#[a-zA-Z][\w-]*|:nth-child\(\d+\))?)*$/),
  width: z.number().int().min(0).max(100000),
  height: z.number().int().min(0).max(100000),
  fontSize: z.number().int().min(0).max(10000)
}).strict()
export type PreviewElement = z.infer<typeof previewElementSchema>
export type PreviewPoint = z.infer<typeof previewPointSchema>
