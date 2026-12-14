import { z } from 'zod'
const position = z.object({ line: z.number().int().nonnegative(), character: z.number().int().nonnegative() }).strict()
export const extensionDocumentEditSchema = z.object({
  expectedVersion: z.number().int().positive(),
  expectedText: z.string().max(1_048_576),
  edits: z.array(z.object({ start: position, end: position, text: z.string().max(1_048_576) }).strict()).min(1).max(500)
}).strict()
export type ExtensionDocumentEdit = z.infer<typeof extensionDocumentEditSchema>
export const extensionDocumentSaveSchema = z.object({ expectedVersion: z.number().int().positive(), expectedText: z.string().max(1_048_576) }).strict()
export type ExtensionDocumentSave = z.infer<typeof extensionDocumentSaveSchema>
export const extensionDocumentBatchSchema = z.array(z.object({
  path: z.string().min(1).max(3000), edit: extensionDocumentEditSchema
}).strict()).min(1).max(16)
export type ExtensionDocumentBatch = z.infer<typeof extensionDocumentBatchSchema>

export const extensionDocumentSnapshotSchema = z.object({
  text: z.string().max(1_048_576),
  languageId: z.string().min(1).max(100),
  version: z.number().int().positive(),
  isDirty: z.boolean(),
  selections: z.array(z.object({ anchor: position, active: position }).strict()).max(100).optional()
}).strict()
export type ExtensionDocumentSnapshot = z.infer<typeof extensionDocumentSnapshotSchema>
export const extensionDocumentRequestSchema = z.object({
  requestId: z.uuid(), root: z.string().min(1).max(3000), path: z.string().min(1).max(3000),
  edit: extensionDocumentEditSchema.nullable().default(null),
  save: extensionDocumentSaveSchema.nullable().default(null),
  batch: extensionDocumentBatchSchema.nullable().default(null),
  expiresAt: z.number().int().positive()
}).strict()
export type ExtensionDocumentRequest = z.infer<typeof extensionDocumentRequestSchema>
export const extensionDocumentResponseSchema = z.object({
  requestId: z.uuid(), document: extensionDocumentSnapshotSchema.nullable(), error: z.string().max(500).nullable()
}).strict()
export type ExtensionDocumentResponse = z.infer<typeof extensionDocumentResponseSchema>
export const extensionDocumentEventSchema = z.object({
  root: z.string().min(1).max(3000), path: z.string().min(1).max(3000),
  kind: z.enum(['changed', 'saved', 'closed', 'selected']), document: extensionDocumentSnapshotSchema.nullable(),
  selections: z.array(z.object({ anchor: position, active: position }).strict()).max(100).default([])
}).strict()
export type ExtensionDocumentEvent = z.infer<typeof extensionDocumentEventSchema>
