/**
 * Session I — designer adapter registry and framework detection.
 *
 * A designer adapter owns one source format end to end: parsing, model
 * description, source-safe operations and preview rendering. `web-html` is the
 * only round-trip adapter in this build. WinForms/WPF/Qt/Android are detection
 * candidates only; they contribute an explicit blocker and never a document.
 */

import type { DesignerFramework, DesignerLevel, DesignerOperation } from '@openassist/shared-contracts'
import {
  applyDesignerOperation,
  componentModel,
  parseHtmlDocument,
  renderDesignerPreview,
  type DesignerComponentModel,
  type HtmlDocumentModel
} from './designer-html'

export type DesignerSourceMode = 'editable' | 'read-only'

export interface DesignerAdapterDescription extends DesignerComponentModel {
  readonly sourceMode: DesignerSourceMode
}

export interface DesignerAdapterRenderOptions {
  readonly baseHref: string
  readonly revision: string
}

/**
 * The service-facing shape is model-erased so a future adapter can carry a
 * different document model without changing the service or IPC contract.
 */
export interface DesignerAdapter {
  readonly framework: DesignerFramework
  readonly level: DesignerLevel
  readonly label: string
  readonly extensions: readonly string[]
  accepts(path: string): boolean
  parse(source: string): unknown
  apply(source: string, model: unknown, operation: DesignerOperation): string
  describe(model: unknown, source: string): DesignerAdapterDescription
  render(model: unknown, options: DesignerAdapterRenderOptions): string
}

interface AdapterSpec<Model extends { readonly sourceMode: DesignerSourceMode }> {
  readonly framework: DesignerFramework
  readonly level: DesignerLevel
  readonly label: string
  readonly extensions: readonly string[]
  parse(source: string): Model
  apply(source: string, model: Model, operation: DesignerOperation): string
  describe(model: Model): Omit<DesignerAdapterDescription, 'sourceMode'>
  render(model: Model, options: DesignerAdapterRenderOptions): string
}

const modelOf = <Model>(model: unknown): Model => model as Model

export const defineDesignerAdapter = <Model extends { readonly sourceMode: DesignerSourceMode }>(
  spec: AdapterSpec<Model>
): DesignerAdapter => {
  const extensions = spec.extensions.map((extension) => extension.toLowerCase())
  return {
    framework: spec.framework,
    level: spec.level,
    label: spec.label,
    extensions,
    accepts: (path) => {
      const lower = path.toLowerCase()
      return extensions.some((extension) => lower.endsWith(extension))
    },
    parse: (source) => spec.parse(source),
    apply: (source, model, operation) => spec.apply(source, modelOf<Model>(model), operation),
    describe: (model) => {
      const typed = modelOf<Model>(model)
      return { ...spec.describe(typed), sourceMode: typed.sourceMode }
    },
    render: (model, options) => spec.render(modelOf<Model>(model), options)
  }
}

export const webHtmlAdapter = defineDesignerAdapter<HtmlDocumentModel>({
  framework: 'web-html',
  level: 'round-trip',
  label: 'HTML / CSS',
  extensions: ['.html', '.htm'],
  parse: parseHtmlDocument,
  apply: applyDesignerOperation,
  describe: (model) => componentModel(model),
  render: renderDesignerPreview
})

/** Registered round-trip adapters. Order is irrelevant while only one exists. */
export const DESIGNER_ADAPTERS: readonly DesignerAdapter[] = [webHtmlAdapter]

export const designerAdapterForPath = (path: string): DesignerAdapter | null =>
  DESIGNER_ADAPTERS.find((adapter) => adapter.accepts(path)) ?? null

export const designerExtensions = (): readonly string[] =>
  [...new Set(DESIGNER_ADAPTERS.flatMap((adapter) => adapter.extensions))]

export interface DesignerFrameworkCandidate {
  readonly id: 'winforms' | 'wpf' | 'qt' | 'android'
  readonly label: string
  readonly level: DesignerLevel
  matches(names: readonly string[]): boolean
  readonly blocker: string
}

/**
 * Detection is evidence-only: a marker produces a named blocker, never a
 * capabilities level or a preview. The feasibility document records the
 * required host/SDK and licensing for each candidate.
 */
export const DESIGNER_FRAMEWORK_CANDIDATES: readonly DesignerFrameworkCandidate[] = [
  {
    id: 'winforms',
    label: 'WinForms',
    level: 'source-only',
    matches: (names) => names.some((name) => name.endsWith('.designer.cs') || name.endsWith('.resx')),
    blocker: 'Open a .Designer.cs file and select Form layout to preview controls in panels and groups and edit literal captions, positions and sizes. Run the project for dynamic layout and custom controls.'
  },
  {
    id: 'wpf',
    label: 'WPF',
    level: 'preview-only',
    matches: (names) => names.some((name) => name.endsWith('.xaml')),
    blocker: 'Open a WPF .xaml file and select XAML layout to preview grids, stacks and standard controls as you edit. Run the Windows application to verify bindings, styles and custom controls.'
  },
  {
    id: 'qt',
    label: 'Qt',
    level: 'external',
    matches: (names) => names.some((name) => name.endsWith('.ui')),
    blocker: 'Qt Designer is an external tool with LGPL/GPL or commercial licensing; native .ui preview is not implemented in this build.'
  },
  {
    id: 'android',
    label: 'Android XML',
    level: 'preview-only',
    matches: (names) => names.includes('androidmanifest.xml') && names.some((name) => name.endsWith('.xml')),
    blocker: 'Choose Layout on an XML file under res/layout for a source preview. Check resources, custom views and constraints on a running Android device.'
  }
]

/** Blocker strings for every detected, unsupported framework. */
export const detectDesignerBlockers = (names: readonly string[]): string[] => {
  const normalized = names.map((name) => name.toLowerCase())
  return DESIGNER_FRAMEWORK_CANDIDATES.filter((candidate) => candidate.matches(normalized)).map(
    (candidate) => candidate.blocker
  )
}
