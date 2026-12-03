/**
 * Session I — visual designer contracts.
 *
 * This is deliberately NOT a universal designer. The only round-trip adapter in
 * this build is `web-html`; unsupported frameworks report their honest level and
 * blocker. Every edit is a model operation with a base revision; saving compares
 * the original source hash so a stale or externally edited file is never
 * overwritten.
 */

import { z } from 'zod'

export const designerFrameworkSchema = z.enum(['web-html'])
export type DesignerFramework = z.infer<typeof designerFrameworkSchema>

export const designerLevelSchema = z.enum(['source-only', 'preview-only', 'external', 'round-trip'])
export type DesignerLevel = z.infer<typeof designerLevelSchema>

export const designerDocumentInfoSchema = z.object({
  path: z.string().min(1).max(4_096),
  name: z.string().min(1).max(255)
}).strict()
export type DesignerDocumentInfo = z.infer<typeof designerDocumentInfoSchema>

export const designerCapabilitiesSchema = z.object({
  framework: designerFrameworkSchema.nullable(),
  level: designerLevelSchema,
  documents: z.array(designerDocumentInfoSchema).max(40),
  reason: z.string().max(500).nullable(),
  /** Runtime prerequisites that are genuinely absent (never invented). */
  blockers: z.array(z.string().max(300)).max(20)
}).strict()
export type DesignerCapabilities = z.infer<typeof designerCapabilitiesSchema>

export const designerPropertyKindSchema = z.enum(['text', 'attribute', 'style'])
export const designerPropertySchema = z.object({
  key: z.string().min(1).max(80),
  label: z.string().min(1).max(120),
  kind: designerPropertyKindSchema,
  value: z.string().max(20_000),
  editable: z.boolean(),
  reason: z.string().max(300).nullable()
}).strict()
export type DesignerProperty = z.infer<typeof designerPropertySchema>

export const designerComponentSchema = z.object({
  id: z.string().min(1).max(40),
  tag: z.string().min(1).max(80),
  label: z.string().min(1).max(160),
  parentId: z.string().max(40).nullable(),
  childIds: z.array(z.string().max(40)).max(500),
  text: z.string().max(20_000).nullable(),
  attributes: z.record(z.string().max(80), z.string().max(20_000)).default({}),
  properties: z.array(designerPropertySchema).max(60),
  editable: z.boolean(),
  readOnlyReason: z.string().max(300).nullable()
}).strict()
export type DesignerComponent = z.infer<typeof designerComponentSchema>

export const designerDiagnosticSchema = z.object({
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string().min(1).max(500),
  line: z.number().int().positive().nullable().default(null)
}).strict()
export type DesignerDiagnostic = z.infer<typeof designerDiagnosticSchema>

export const designerDocumentSchema = z.object({
  id: z.uuid(),
  path: z.string().min(1).max(4_096),
  framework: designerFrameworkSchema,
  /** sha256 of the current designer source; every edit is based on this. */
  revision: z.string().regex(/^[0-9a-f]{64}$/u),
  /** sha256 of the source last read from/written to disk. */
  baseHash: z.string().regex(/^[0-9a-f]{64}$/u),
  source: z.string().max(1_048_576),
  previewUrl: z.string().max(2_000).nullable(),
  dirty: z.boolean(),
  canUndo: z.boolean(),
  canRedo: z.boolean(),
  sourceMode: z.enum(['editable', 'read-only']),
  components: z.array(designerComponentSchema).max(500),
  rootIds: z.array(z.string().max(40)).max(20),
  diagnostics: z.array(designerDiagnosticSchema).max(100)
}).strict()
export type DesignerDocument = z.infer<typeof designerDocumentSchema>

export const designerOperationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    componentId: z.string().min(1).max(40),
    value: z.string().max(20_000)
  }).strict(),
  z.object({
    kind: z.literal('attribute'),
    componentId: z.string().min(1).max(40),
    name: z.string().min(1).max(80),
    value: z.string().max(20_000)
  }).strict(),
  z.object({
    kind: z.literal('insert'),
    parentId: z.string().min(1).max(40),
    tag: z.enum(['h1', 'h2', 'p', 'button', 'div', 'span', 'section']),
    text: z.string().max(20_000)
  }).strict(),
  z.object({
    kind: z.literal('style'),
    componentId: z.string().min(1).max(40),
    property: z.string().min(1).max(80),
    value: z.string().max(2_000)
  }).strict()
])
export type DesignerOperation = z.infer<typeof designerOperationSchema>

export const designerOpenInputSchema = z.object({ path: z.string().min(1).max(4_096) }).strict()
export type DesignerOpenInput = z.infer<typeof designerOpenInputSchema>

export const designerEditInputSchema = z.object({
  documentId: z.uuid(),
  baseRevision: z.string().regex(/^[0-9a-f]{64}$/u),
  operation: designerOperationSchema
}).strict()
export type DesignerEditInput = z.infer<typeof designerEditInputSchema>

export const designerDocumentIdInputSchema = z.object({
  documentId: z.uuid(),
  baseRevision: z.string().regex(/^[0-9a-f]{64}$/u)
}).strict()
export type DesignerDocumentIdInput = z.infer<typeof designerDocumentIdInputSchema>

export const designerCloseInputSchema = z.object({ documentId: z.uuid() }).strict()
export type DesignerCloseInput = z.infer<typeof designerCloseInputSchema>

export const designerSaveInputSchema = z.object({
  documentId: z.uuid(),
  expectedRevision: z.string().regex(/^[0-9a-f]{64}$/u),
  dirtyPaths: z.array(z.string().max(4_096)).max(500).default([])
}).strict()
export type DesignerSaveInput = z.infer<typeof designerSaveInputSchema>

export const designerSavedSchema = z.object({
  document: designerDocumentSchema,
  savedHash: z.string().regex(/^[0-9a-f]{64}$/u),
  modifiedAt: z.number().int().nonnegative()
}).strict()
export type DesignerSaved = z.infer<typeof designerSavedSchema>

export const designerDocumentResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: designerDocumentSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type DesignerDocumentResult = z.infer<typeof designerDocumentResultSchema>

export const designerSaveResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: designerSavedSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type DesignerSaveResult = z.infer<typeof designerSaveResultSchema>

export const designerCapabilitiesResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: designerCapabilitiesSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type DesignerCapabilitiesResult = z.infer<typeof designerCapabilitiesResultSchema>

export const designerCloseResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ closed: z.boolean() }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict() }).strict()
])
export type DesignerCloseResult = z.infer<typeof designerCloseResultSchema>
