/**
 * A25 §25 — extensions contracts.
 *
 * Two tiers are modelled here:
 *  - Tier 2: declarative VS Code contributions this build can activate (language
 *    configurations, snippets, themes, TextMate grammars).
 *  - Tier 1: code in a disposable utility process (opt-in via `sxclaw.tier`), with a
 *    permission grant and a deliberately scoped subset of the VS Code API: tree views,
 *    commands, validated configuration and safe keybindings.
 *
 * Anything a package declares that this build does not activate is listed as
 * unsupported instead of being silently ignored. This is not full VS Code
 * compatibility, and the types below say exactly what is supported.
 */

import { z } from 'zod'

export const EXTENSION_SIDEBAR_PREFIX = 'ext.'
export const extensionSidebarTabSchema = z.string().min(1).max(160).regex(/^(?:explorer|search|git|debug|android|extensions|languages|designer|ext\.[A-Za-z0-9][A-Za-z0-9._-]*)$/u)
export type ExtensionSidebarTab = z.infer<typeof extensionSidebarTabSchema>

export const extensionSourceSchema = z.enum(['vsix', 'open-vsx'])
export type ExtensionSource = z.infer<typeof extensionSourceSchema>

/** `partial` means installed and usable, but some declared contributions are not activated. */
export const extensionCompatibilitySchema = z.enum(['compatible', 'partial'])
export type ExtensionCompatibility = z.infer<typeof extensionCompatibilitySchema>

/**
 * The honest classification the UI shows. `activation-failed` is derived in the
 * renderer from the live host status for the extension; the stored value is computed
 * from enablement and the contribution audit.
 */
export const extensionCompatibilityStatusSchema = z.enum([
  'verified-compatible',
  'partially-compatible',
  'installed-unsupported',
  'disabled',
  'activation-failed'
])
export type ExtensionCompatibilityStatus = z.infer<typeof extensionCompatibilityStatusSchema>

const errorSchema = z.object({ code: z.string().min(1), message: z.string().min(1) }).strict()

const idSchema = z.string().min(1).max(120)
const languageIdSchema = z.string().min(1).max(80)
const contributionIdSchema = z.string().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/u)

/** Capabilities a Tier 1 package may ask for; each one is granted or denied by the user. */
export const extensionPermissionSchema = z.enum([
  'commands',
  'notifications',
  'workspace-read',
  'workspace-edit',
  'workspace-save',
  'status',
  'views',
  'configuration',
  /** Create named output channels in the IDE bottom panel. */
  'output',
  /** Open real Quick Pick / Input Box prompts owned by this extension. */
  'ui',
  /** Host extension-provided HTML inside the isolated webview runtime. */
  'webviews',
  /** Request an explicitly consented authentication session (Session M). */
  'authentication'
])
export type ExtensionPermission = z.infer<typeof extensionPermissionSchema>

export const extensionLanguageContributionSchema = z.object({
  id: languageIdSchema,
  extensions: z.array(z.string().min(1).max(20)).max(40),
  aliases: z.array(z.string().min(1).max(80)).max(40),
  /** Sanitized Monaco `LanguageConfiguration`; null when the package declares none. */
  configuration: z.record(z.string(), z.unknown()).nullable()
}).strict()
export type ExtensionLanguageContribution = z.infer<typeof extensionLanguageContributionSchema>

export const extensionSnippetSchema = z.object({
  language: languageIdSchema,
  name: z.string().min(1).max(120),
  prefixes: z.array(z.string().min(1).max(80)).min(1).max(20),
  body: z.array(z.string().max(4_000)).min(1).max(200),
  description: z.string().max(500).nullable()
}).strict()
export type ExtensionSnippet = z.infer<typeof extensionSnippetSchema>

export const extensionThemeSchema = z.object({
  /** Stable activation id: `<extensionId>::<label>`. */
  id: z.string().min(1).max(200),
  label: z.string().min(1).max(120),
  base: z.enum(['vs', 'vs-dark', 'hc-black']),
  /** Sanitized workbench colors (Monaco-known keys only). */
  colors: z.record(z.string(), z.string()),
  /** TextMate token colors, scope-prefix preserved for the renderer's mapping. */
  tokenColors: z.array(z.object({
    scopes: z.array(z.string().min(1).max(200)).min(1).max(8),
    foreground: z.string().max(32).nullable(),
    fontStyle: z.enum(['', 'italic', 'bold', 'underline', 'italic bold', 'bold italic']).nullable()
  }).strict()).max(200)
}).strict()
export type ExtensionTheme = z.infer<typeof extensionThemeSchema>

/**
 * A TextMate grammar contributed by a Tier 2 package (Milestone 40).
 *
 * The grammar file itself is NOT part of the activation payload: the renderer asks for it
 * through a dedicated, path-validated IPC when the language is first used, so a large
 * grammar never ships in every `extensions.state()` response.
 */
export const extensionGrammarSchema = z.object({
  /** Null marks an included scope with no independent tokens provider. */
  language: languageIdSchema.nullable(),
  scopeName: z.string().min(1).max(200),
  /** Package-relative path, verified to stay inside the extension at install and read time. */
  path: z.string().min(1).max(500)
}).strict()
export type ExtensionGrammarContribution = z.infer<typeof extensionGrammarSchema>

export const extensionActivationSchema = z.object({
  languages: z.array(extensionLanguageContributionSchema).max(200),
  snippets: z.array(extensionSnippetSchema).max(10_000),
  // Up to 200 installed packages, each with at most 10 parsed themes.
  themes: z.array(extensionThemeSchema).max(2_000),
  /** TextMate grammars for contributed languages (built-in languages keep Monarch). */
  grammars: z.array(extensionGrammarSchema).max(50),
  /** Honest reasons a contribution was skipped (unreadable file, unsupported shape). */
  notes: z.array(z.string().max(500)).max(50)
}).strict()
export type ExtensionActivation = z.infer<typeof extensionActivationSchema>

/* ------------------------------------------------------------------ *
 * Tier 1 contribution registry (Session F)
 * ------------------------------------------------------------------ */

/** An activity-bar container this build can render. Other locations are unsupported. */
export const extensionViewContainerSchema = z.object({
  id: contributionIdSchema,
  title: z.string().min(1).max(80),
  /** Package-relative icon path, validated at install and again when it is served. */
  icon: z.string().min(1).max(300).nullable()
}).strict()
export type ExtensionViewContainer = z.infer<typeof extensionViewContainerSchema>

/** A contributed view. Only tree views and extension-owned webviews are implemented. */
export const extensionViewTypeSchema = z.enum(['tree', 'webview'])
export type ExtensionViewType = z.infer<typeof extensionViewTypeSchema>
export const extensionViewSchema = z.object({
  id: contributionIdSchema,
  name: z.string().min(1).max(80),
  containerId: contributionIdSchema,
  /** Tree views use a TreeDataProvider; webviews use a WebviewViewProvider. */
  type: extensionViewTypeSchema.default('tree'),
  /** Restricted `when` clause evaluated against view/workspace context. */
  when: z.string().max(300).nullable(),
  icon: z.string().min(1).max(300).nullable()
}).strict()
export type ExtensionViewContribution = z.infer<typeof extensionViewSchema>

export const extensionCommandContributionSchema = z.object({
  id: contributionIdSchema,
  title: z.string().min(1).max(120),
  category: z.string().max(80).nullable(),
  icon: z.string().max(300).nullable()
}).strict()
export type ExtensionCommandContribution = z.infer<typeof extensionCommandContributionSchema>

/** One menu item. Unknown `when` keys simply make the item invisible, never visible. */
export const extensionMenuItemSchema = z.object({
  command: contributionIdSchema,
  when: z.string().max(300).nullable(),
  group: z.string().max(80).nullable()
}).strict()
export type ExtensionMenuItem = z.infer<typeof extensionMenuItemSchema>

/** Only the three menu locations this build renders; everything else is audited. */
export const extensionMenusSchema = z.object({
  viewTitle: z.array(extensionMenuItemSchema).max(50),
  viewItemContext: z.array(extensionMenuItemSchema).max(50),
  commandPalette: z.array(extensionMenuItemSchema).max(100)
}).strict()
export type ExtensionMenus = z.infer<typeof extensionMenusSchema>

const configurationValueSchema = z.union([z.string().max(4_000), z.number().finite(), z.boolean(), z.null()])

export const extensionConfigurationPropertySchema = z.object({
  /** Declared key; the parser enforces the extension's own namespace. */
  key: z.string().min(1).max(160),
  title: z.string().max(120).nullable(),
  description: z.string().max(500).nullable(),
  type: z.enum(['boolean', 'string', 'number', 'integer', 'enum']),
  default: configurationValueSchema,
  /** Allowed values for `enum`; empty for every other type. */
  enum: z.array(z.string().max(120)).max(50),
  scope: z.enum(['window', 'resource']),
  minimum: z.number().finite().nullable(),
  maximum: z.number().finite().nullable()
}).strict()
export type ExtensionConfigurationProperty = z.infer<typeof extensionConfigurationPropertySchema>

export const extensionKeybindingSchema = z.object({
  command: contributionIdSchema,
  /** Normalized key chord, e.g. `ctrl+alt+r`. */
  key: z.string().min(3).max(80).regex(/^(?:ctrl|shift|alt|meta)(?:\+(?:ctrl|shift|alt|meta))*\+[a-z0-9][a-z0-9._-]*$/u),
  /** Optional platform override for macOS; null uses `key`. */
  mac: z.string().min(3).max(80).regex(/^(?:ctrl|shift|alt|meta)(?:\+(?:ctrl|shift|alt|meta))*\+[a-z0-9][a-z0-9._-]*$/u).nullable(),
  when: z.string().max(300).nullable()
}).strict()
export type ExtensionKeybinding = z.infer<typeof extensionKeybindingSchema>

export const extensionContributionsSchema = z.object({
  viewsContainers: z.array(extensionViewContainerSchema).max(10),
  views: z.array(extensionViewSchema).max(50),
  commands: z.array(extensionCommandContributionSchema).max(200),
  menus: extensionMenusSchema,
  configuration: z.array(extensionConfigurationPropertySchema).max(100),
  keybindings: z.array(extensionKeybindingSchema).max(50),
  /** Supported activation events (`onView:` / `onCommand:`), deduplicated. */
  activationEvents: z.array(z.string().max(160)).max(100)
}).strict()
export type ExtensionContributions = z.infer<typeof extensionContributionsSchema>

export const EMPTY_EXTENSION_CONTRIBUTIONS: ExtensionContributions = Object.freeze({
  viewsContainers: [],
  views: [],
  commands: [],
  menus: { viewTitle: [], viewItemContext: [], commandPalette: [] },
  configuration: [],
  keybindings: [],
  activationEvents: []
})

export const installedExtensionSchema = z.object({
  id: idSchema,
  version: z.string().min(1).max(40),
  source: extensionSourceSchema,
  enabled: z.boolean(),
  displayName: z.string().max(120).nullable(),
  description: z.string().max(500).nullable(),
  /** Package-relative logo, served through the confined asset reader. */
  iconPath: z.string().max(500).nullable().optional(),
  compatibility: extensionCompatibilitySchema,
  /** Derived, honest classification (enablement + contribution audit). */
  status: extensionCompatibilityStatusSchema,
  /** Contribution counts that ARE active for this extension. */
  active: z.object({
    languages: z.array(languageIdSchema).max(100),
    snippets: z.number().int().nonnegative(),
    themes: z.array(z.object({ id: z.string().min(1).max(200), label: z.string().min(1).max(120) }).strict()).max(512),
    /** TextMate grammars active by scope name. */
    grammars: z.array(z.string().min(1).max(200)).max(50),
    /** Active views (tree + webview), in contribution order. */
    views: z.array(z.string().min(1).max(120)).max(100).default([]),
    /** Active webview views. */
    webviews: z.array(z.string().min(1).max(120)).max(100).default([]),
    /** Active contributed commands. */
    commands: z.array(z.string().min(1).max(120)).max(200).default([]),
    configuration: z.number().int().nonnegative().default(0),
    keybindings: z.number().int().nonnegative().default(0)
  }).strict(),
  /** The validated registry payload the renderer can act on (empty when disabled). */
  contributions: extensionContributionsSchema.default(EMPTY_EXTENSION_CONTRIBUTIONS),
  /** Declared contribution kinds this build does not activate. */
  unsupported: z.array(z.string().min(1).max(80)).max(60),
  /**
   * Truthful build-level capability report for this package. Never a Marketplace
   * compatibility claim: it lists the APIs this build actually exposes to the
   * package and the known gaps.
   */
  capabilities: z.object({
    supported: z.array(z.string().min(1).max(120)).max(100).default([]),
    unsupported: z.array(z.string().min(1).max(120)).max(100).default([]),
    limitations: z.array(z.string().min(1).max(300)).max(40).default([])
  }).strict().default({ supported: [], unsupported: [], limitations: [] }),
  /** 1 = code in the sandboxed host (opt-in via `sxclaw.tier`), 2 = declarative only. */
  tier: z.union([z.literal(1), z.literal(2)]),
  permissions: z.object({
    declared: z.array(extensionPermissionSchema).max(20),
    approved: z.array(extensionPermissionSchema).max(20)
  }).strict(),
  installedAt: z.number().int().nonnegative()
}).strict()
export type InstalledExtension = z.infer<typeof installedExtensionSchema>

export const extensionsStateSchema = z.object({
  installed: z.array(installedExtensionSchema).max(1000),
  activation: extensionActivationSchema
}).strict()
export type ExtensionsState = z.infer<typeof extensionsStateSchema>

/** One Open VSX search hit. Compatibility is only known after the manifest is read. */
export const openVsxExtensionSchema = z.object({
  namespace: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  version: z.string().min(1).max(40),
  displayName: z.string().max(120).nullable(),
  description: z.string().max(500).nullable(),
  downloadCount: z.number().int().nonnegative(),
  iconUrl: z.string().max(1_000).nullable(),
  categories: z.array(z.string().min(1).max(60)).max(20).default([]),
  lastUpdated: z.string().max(40).nullable().default(null),
  source: z.literal('open-vsx').default('open-vsx')
}).strict()
export type OpenVsxExtension = z.infer<typeof openVsxExtensionSchema>

export const extensionCatalogSortSchema = z.enum(['relevance', 'downloads', 'updated', 'universal', 'native'])
export type ExtensionCatalogSort = z.infer<typeof extensionCatalogSortSchema>

export const extensionSearchInputSchema = z.object({
  query: z.string().max(120),
  offset: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).default(0),
  limit: z.number().int().positive().max(60).default(24),
  category: z.string().max(60).nullable().default(null),
  sortBy: extensionCatalogSortSchema.default('relevance')
}).strict()
export type ExtensionSearchInput = z.infer<typeof extensionSearchInputSchema>

export const extensionCatalogDetailInputSchema = z.object({
  namespace: z.string().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/u),
  name: z.string().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/u),
  version: z.string().min(1).max(40).nullable().default(null)
}).strict()
export type ExtensionCatalogDetailInput = z.infer<typeof extensionCatalogDetailInputSchema>

export const extensionCatalogDetailSchema = z.object({
  namespace: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  version: z.string().min(1).max(40),
  displayName: z.string().max(120).nullable(),
  description: z.string().max(2_000).nullable(),
  iconUrl: z.string().max(1_000).nullable(),
  downloadCount: z.number().int().nonnegative(),
  averageRating: z.number().nonnegative().nullable(),
  reviewCount: z.number().int().nonnegative().nullable(),
  lastUpdated: z.string().max(40).nullable(),
  categories: z.array(z.string().min(1).max(60)).max(20),
  versions: z.array(z.string().min(1).max(40)).max(100),
  readme: z.string().max(200_000).nullable(),
  changelog: z.string().max(100_000).nullable(),
  license: z.string().max(100_000).nullable(),
  repositoryUrl: z.string().max(1_000).nullable(),
  homepageUrl: z.string().max(1_000).nullable(),
  source: z.literal('open-vsx'),
  /** Open VSX does not provide an authoritative publisher-verification signal here. */
  publisherVerification: z.literal('unavailable'),
  /** Present only when the registry supplied a checksum for the selected version. */
  archiveSha256: z.string().regex(/^[0-9a-f]{64}$/u).nullable()
}).strict()
export type ExtensionCatalogDetail = z.infer<typeof extensionCatalogDetailSchema>

export const extensionCatalogDetailResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionCatalogDetailSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionCatalogDetailResult = z.infer<typeof extensionCatalogDetailResultSchema>

export const extensionInstallReviewSchema = z.object({
  /** Publisher declarations for the workspace host, before activation. */
  hostContributions: z.array(z.string().min(1).max(80)).max(60).optional(),
  requirements: z.object({
    notes: z.array(z.string().max(256)).max(10).optional(),
    engine: z.string().max(256).nullable(),
    host: z.string().max(64).nullable(),
    status: z.enum(['matches', 'check', 'unknown']),
    dependencies: z.array(z.string().max(210)).max(256),
    bundled: z.array(z.string().max(210)).max(256),
    proposed: z.array(z.string().max(128)).max(256),
    limited: z.boolean()
  }).strict().optional(),
  token: z.string().min(32).max(128),
  namespace: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  version: z.string().min(1).max(40),
  displayName: z.string().max(120).nullable(),
  description: z.string().max(500).nullable(),
  source: z.literal('open-vsx'),
  sha256: z.string().regex(/^[0-9a-f]{64}$/u).nullable(),
  permissions: z.array(extensionPermissionSchema).max(20),
  tier: z.union([z.literal(1), z.literal(2), z.literal('runtime')]),
  compatibility: extensionCompatibilitySchema,
  contributions: extensionContributionsSchema,
  unsupported: z.array(z.string().min(1).max(80)).max(60),
  /** Present for a staged update; absent for a first install. */
  operation: z.enum(['install', 'update']).optional(),
  previousVersion: z.string().min(1).max(40).nullable().optional(),
  addedPermissions: z.array(extensionPermissionSchema).max(20).optional(),
  removedPermissions: z.array(extensionPermissionSchema).max(20).optional(),
  /** True when the service retained a recoverable copy of the previous version. */
  rollbackAvailable: z.boolean().optional()
}).strict()
export type ExtensionInstallReview = z.infer<typeof extensionInstallReviewSchema>

export const extensionInstallReviewResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionInstallReviewSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionInstallReviewResult = z.infer<typeof extensionInstallReviewResultSchema>

export const extensionInstallReviewedInputSchema = z.object({
  token: z.string().min(32).max(128)
}).strict()
export type ExtensionInstallReviewedInput = z.infer<typeof extensionInstallReviewedInputSchema>

export const extensionRegistryInstallInputSchema = z.object({
  namespace: z.string().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/u),
  name: z.string().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/u),
  version: z.string().min(1).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9._+-]*$/u)
}).strict()
export type ExtensionRegistryInstallInput = z.infer<typeof extensionRegistryInstallInputSchema>

export const extensionIdInputSchema = z.object({ id: idSchema }).strict()
export type ExtensionIdInput = z.infer<typeof extensionIdInputSchema>

export const extensionEnabledInputSchema = z.object({
  id: idSchema,
  enabled: z.boolean()
}).strict()
export type ExtensionEnabledInput = z.infer<typeof extensionEnabledInputSchema>

/** Ask for one activated grammar's text (path re-validated against the installed record). */
export const extensionGrammarInputSchema = z.object({
  id: idSchema,
  scopeName: z.string().min(1).max(200)
}).strict()
export type ExtensionGrammarInput = z.infer<typeof extensionGrammarInputSchema>

export const extensionGrammarSourceSchema = z.object({
  id: idSchema,
  language: languageIdSchema.nullable(),
  scopeName: z.string().min(1).max(200),
  /** Grammar text — JSON, JSONC or plist — capped by the main process. */
  content: z.string().max(8 * 1024 * 1024)
}).strict()
export type ExtensionGrammarSource = z.infer<typeof extensionGrammarSourceSchema>

/** Read one package-relative image for a contributed container/view/tree icon. */
export const extensionAssetInputSchema = z.object({
  id: idSchema,
  path: z.string().min(1).max(300)
}).strict()
export type ExtensionAssetInput = z.infer<typeof extensionAssetInputSchema>

export const extensionAssetSchema = z.object({
  id: idSchema,
  path: z.string().min(1).max(300),
  mime: z.enum(['image/png', 'image/svg+xml', 'image/jpeg', 'image/webp']),
  /** `data:` URL. SVG is rendered through `<img>`, which never executes its scripts. */
  dataUrl: z.string().min(1).max(400_000)
}).strict()
export type ExtensionAsset = z.infer<typeof extensionAssetSchema>

/** Tree nodes are flattened values, never executable code or arbitrary renderer HTML. */
export const extensionTreeIconSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('theme'), value: z.string().min(1).max(80) }).strict(),
  z.object({ kind: z.literal('asset'), value: z.string().min(1).max(300) }).strict()
])
export type ExtensionTreeIcon = z.infer<typeof extensionTreeIconSchema>

export const extensionTreeItemSchema = z.object({
  /** Opaque, host-issued element handle for `getChildren(handle)`. */
  handle: z.number().int().nonnegative(),
  /** Optional stable TreeItem.id contributed by the extension. */
  id: z.string().max(200).nullable(),
  label: z.string().max(300),
  description: z.string().max(300).nullable(),
  tooltip: z.string().max(1_000).nullable(),
  collapsibleState: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  icon: extensionTreeIconSchema.nullable(),
  contextValue: z.string().max(120).nullable(),
  command: z.object({
    command: contributionIdSchema,
    title: z.string().max(200).nullable(),
    /** JSON-safe arguments, capped by the host before serialization. */
    arguments: z.array(z.unknown()).max(10)
  }).strict().nullable()
}).strict()
export type ExtensionTreeItem = z.infer<typeof extensionTreeItemSchema>

export const extensionTreeInputSchema = z.object({
  id: idSchema,
  viewId: contributionIdSchema,
  parentHandle: z.number().int().nonnegative().nullable().optional()
}).strict()
export type ExtensionTreeInput = z.infer<typeof extensionTreeInputSchema>

export const extensionTreeSchema = z.object({
  id: idSchema,
  viewId: contributionIdSchema,
  generation: z.number().int().nonnegative(),
  nodes: z.array(extensionTreeItemSchema).max(500)
}).strict()
export type ExtensionTree = z.infer<typeof extensionTreeSchema>

/** Pushed when an extension's provider fires onDidChangeTreeData. */
export const extensionTreeEventSchema = z.object({
  id: idSchema,
  viewId: contributionIdSchema,
  generation: z.number().int().nonnegative()
}).strict()
export type ExtensionTreeEvent = z.infer<typeof extensionTreeEventSchema>

/** Resolved configuration values (defaults, then user, then workspace overrides). */
export const extensionConfigurationSchema = z.object({
  id: idSchema,
  /** Merged values the host and UI read. */
  values: z.record(z.string(), configurationValueSchema),
  /** Declared defaults only. */
  defaults: z.record(z.string(), configurationValueSchema),
  /** User-level overrides. */
  user: z.record(z.string(), configurationValueSchema),
  /** Current-workspace overrides (empty when no workspace is open). */
  workspace: z.record(z.string(), configurationValueSchema)
}).strict()
export type ExtensionConfiguration = z.infer<typeof extensionConfigurationSchema>

export const extensionConfigurationInputSchema = z.object({
  id: idSchema,
  /** null/absent targets the user-level override; a uuid targets that workspace. */
  workspaceId: z.uuid().nullable().optional()
}).strict()
export type ExtensionConfigurationInput = z.infer<typeof extensionConfigurationInputSchema>

export const extensionConfigurationSetInputSchema = z.object({
  id: idSchema,
  key: z.string().min(1).max(160),
  value: configurationValueSchema,
  workspaceId: z.uuid().nullable().optional()
}).strict()
export type ExtensionConfigurationSetInput = z.infer<typeof extensionConfigurationSetInputSchema>

export const extensionConfigurationResetInputSchema = z.object({
  id: idSchema,
  key: z.string().min(1).max(160),
  workspaceId: z.uuid().nullable().optional()
}).strict()
export type ExtensionConfigurationResetInput = z.infer<typeof extensionConfigurationResetInputSchema>


/* ------------------------------------------------------------------ *
 * Session J — output channels, user prompts and webview runtime
 * ------------------------------------------------------------------ */

const outputLineSchema = z.string().max(16_384)

export const extensionOutputChannelSchema = z.object({
  id: z.uuid(),
  extensionId: idSchema,
  name: z.string().min(1).max(120),
  lineCount: z.number().int().nonnegative().max(10_000)
}).strict()
export type ExtensionOutputChannel = z.infer<typeof extensionOutputChannelSchema>

export const extensionOutputStateSchema = z.object({
  channels: z.array(z.object({
    id: z.uuid(),
    extensionId: idSchema,
    name: z.string().min(1).max(120),
    lines: z.array(outputLineSchema).max(2_000)
  }).strict()).max(40)
}).strict()
export type ExtensionOutputState = z.infer<typeof extensionOutputStateSchema>

export const extensionOutputEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('created'), channel: extensionOutputChannelSchema }).strict(),
  z.object({ type: z.literal('append'), channelId: z.uuid(), text: outputLineSchema }).strict(),
  z.object({ type: z.literal('clear'), channelId: z.uuid() }).strict(),
  z.object({ type: z.literal('show'), channelId: z.uuid() }).strict(),
  z.object({ type: z.literal('hide'), channelId: z.uuid() }).strict(),
  z.object({ type: z.literal('disposed'), channelId: z.uuid() }).strict()
])
export type ExtensionOutputEvent = z.infer<typeof extensionOutputEventSchema>

export const extensionOutputStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionOutputStateSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionOutputStateResult = z.infer<typeof extensionOutputStateResultSchema>

export const extensionQuickPickItemSchema = z.object({
  label: z.string().min(1).max(300),
  description: z.string().max(300).nullable(),
  detail: z.string().max(1_000).nullable(),
  picked: z.boolean()
}).strict()
export type ExtensionQuickPickItem = z.infer<typeof extensionQuickPickItemSchema>

export const extensionQuickPickOptionsSchema = z.object({
  title: z.string().max(120).nullable(),
  placeHolder: z.string().max(300).nullable(),
  canPickMany: z.boolean(),
  ignoreFocusOut: z.boolean(),
  matchOnDescription: z.boolean(),
  matchOnDetail: z.boolean()
}).strict()
export type ExtensionQuickPickOptions = z.infer<typeof extensionQuickPickOptionsSchema>

export const extensionInputBoxOptionsSchema = z.object({
  title: z.string().max(120).nullable(),
  prompt: z.string().max(500).nullable(),
  placeHolder: z.string().max(300).nullable(),
  value: z.string().max(4_000),
  password: z.boolean(),
  ignoreFocusOut: z.boolean(),
  /** True when the host has a real validateInput(value) callback to consult. */
  validates: z.boolean()
}).strict()
export type ExtensionInputBoxOptions = z.infer<typeof extensionInputBoxOptionsSchema>

export const extensionUiRequestSchema = z.discriminatedUnion('kind', [
  z.object({
    requestId: z.uuid(),
    extensionId: idSchema,
    kind: z.literal('quickPick'),
    items: z.array(extensionQuickPickItemSchema).min(1).max(200),
    options: extensionQuickPickOptionsSchema
  }).strict(),
  z.object({
    requestId: z.uuid(),
    extensionId: idSchema,
    kind: z.literal('inputBox'),
    options: extensionInputBoxOptionsSchema
  }).strict()
])
export type ExtensionUiRequest = z.infer<typeof extensionUiRequestSchema>

export const extensionUiResponseInputSchema = z.discriminatedUnion('kind', [
  z.object({
    requestId: z.uuid(),
    kind: z.literal('quickPick'),
    /** Zero-based indices, or null when the user cancelled. */
    selected: z.array(z.number().int().nonnegative().max(199)).max(200).nullable()
  }).strict(),
  z.object({
    requestId: z.uuid(),
    kind: z.literal('inputBox'),
    value: z.string().max(4_000).nullable()
  }).strict()
])
export type ExtensionUiResponseInput = z.infer<typeof extensionUiResponseInputSchema>

export const extensionUiCanceledSchema = z.object({ requestId: z.uuid() }).strict()
export type ExtensionUiCanceled = z.infer<typeof extensionUiCanceledSchema>

export const extensionUiValidationInputSchema = z.object({
  requestId: z.uuid(),
  value: z.string().max(4_000)
}).strict()
export type ExtensionUiValidationInput = z.infer<typeof extensionUiValidationInputSchema>

export const extensionUiValidationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ message: z.string().max(500).nullable() }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionUiValidationResult = z.infer<typeof extensionUiValidationResultSchema>

export const extensionWebviewInputSchema = z.object({
  id: idSchema,
  viewId: contributionIdSchema
}).strict()
export type ExtensionWebviewInput = z.infer<typeof extensionWebviewInputSchema>

export const extensionWebviewOpenSchema = z.object({
  id: idSchema,
  viewId: contributionIdSchema,
  /** Loopback-only, tokenised preview URL served by the owning extension host. */
  url: z.string().min(1).max(2_000).regex(/^http:\/\/127\.0\.0\.1:\d+\//u),
  generation: z.number().int().nonnegative()
}).strict()
export type ExtensionWebviewOpen = z.infer<typeof extensionWebviewOpenSchema>

export const extensionWebviewOpenResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionWebviewOpenSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionWebviewOpenResult = z.infer<typeof extensionWebviewOpenResultSchema>

export const extensionWebviewMessageInputSchema = z.object({
  id: idSchema,
  viewId: contributionIdSchema,
  payload: z.unknown()
}).strict()
export type ExtensionWebviewMessageInput = z.infer<typeof extensionWebviewMessageInputSchema>

export const extensionWebviewEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('message'),
    id: idSchema,
    viewId: contributionIdSchema,
    payload: z.unknown()
  }).strict(),
  z.object({
    type: z.literal('updated'),
    id: idSchema,
    viewId: contributionIdSchema,
    generation: z.number().int().nonnegative()
  }).strict(),
  z.object({
    type: z.literal('closed'),
    id: idSchema,
    viewId: contributionIdSchema
  }).strict()
])
export type ExtensionWebviewEvent = z.infer<typeof extensionWebviewEventSchema>


export const extensionsStateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionsStateSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionsStateResult = z.infer<typeof extensionsStateResultSchema>

export const extensionCatalogPageSchema = z.object({
  results: z.array(openVsxExtensionSchema).max(60),
  total: z.number().int().nonnegative(),
  offset: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  hasMore: z.boolean(),
  source: z.literal('open-vsx')
}).strict()

export const extensionSearchResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionCatalogPageSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionSearchResult = z.infer<typeof extensionSearchResultSchema>

export const extensionInstallResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.union([z.object({ extension: installedExtensionSchema }).strict(), z.object({ runtimeInstalled: z.literal(true), packageFile: z.string().min(1).optional() }).strict()]) }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionInstallResult = z.infer<typeof extensionInstallResultSchema>

/** §25.2 Update: per-extension latest-version status from its source registry. */
export const extensionUpdateStatusSchema = z.object({
  id: z.string().min(1).max(120),
  currentVersion: z.string().min(1).max(40),
  /** Null when the source cannot report a version (VSIX install, network failure). */
  latestVersion: z.string().max(40).nullable(),
  updateAvailable: z.boolean(),
  reason: z.enum(['registry', 'source', 'unreachable'])
}).strict()
export type ExtensionUpdateStatus = z.infer<typeof extensionUpdateStatusSchema>

export const extensionUpdatesResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ updates: z.array(extensionUpdateStatusSchema).max(1000) }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionUpdatesResult = z.infer<typeof extensionUpdatesResultSchema>

export const extensionMutationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({}).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionMutationResult = z.infer<typeof extensionMutationResultSchema>

export const extensionGrammarResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionGrammarSourceSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionGrammarResult = z.infer<typeof extensionGrammarResultSchema>

export const extensionAssetResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionAssetSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionAssetResult = z.infer<typeof extensionAssetResultSchema>

export const extensionTreeResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionTreeSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionTreeResult = z.infer<typeof extensionTreeResultSchema>

export const extensionConfigurationResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionConfigurationSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionConfigurationResult = z.infer<typeof extensionConfigurationResultSchema>

/**
 * Tier 1 host status. `state` describes the separate process that runs extension code;
 * `error` carries the reason it refused to start or the reason it died.
 */
export const extensionHostStatusSchema = z.object({
  state: z.enum(['stopped', 'running', 'failed']),
  extensionId: idSchema.nullable(),
  commands: z.array(z.object({ id: z.string().min(1).max(120), extensionId: idSchema }).strict()).max(200),
  /** Views whose tree data provider registered during activation. */
  views: z.array(z.object({ id: z.string().min(1).max(120), extensionId: idSchema }).strict()).max(100).default([]),
  /** Webview views whose provider registered during activation. */
  webviews: z.array(z.object({ id: z.string().min(1).max(120), extensionId: idSchema }).strict()).max(100).default([]),
  /** Activation event/reason the host started for, when known. */
  activationEvent: z.string().max(160).nullable().default(null),
  /** Last fatal reason (activation refused, timeout, crash); null when healthy. */
  error: z.string().max(500).nullable(),
  /** Recent notifications/status lines from the extension, newest last. */
  messages: z.array(z.string().max(500)).max(20)
}).strict()
export type ExtensionHostStatus = z.infer<typeof extensionHostStatusSchema>

export const extensionHostStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: extensionHostStatusSchema }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionHostStatusResult = z.infer<typeof extensionHostStatusResultSchema>

export const extensionHostActionInputSchema = z.object({
  id: idSchema,
  /** e.g. `onView:<viewId>` or `onCommand:<commandId>`; the manager records it. */
  reason: z.string().max(160).optional()
}).strict()
export type ExtensionHostActionInput = z.infer<typeof extensionHostActionInputSchema>

/** Stop one host, or every live host when no id is given. */
export const extensionHostStopInputSchema = z.object({
  id: idSchema.optional()
}).strict()
export type ExtensionHostStopInput = z.infer<typeof extensionHostStopInputSchema>

/** Approve exactly the permissions the package declared (never more). */
export const extensionPermissionsInputSchema = z.object({
  id: idSchema,
  permissions: z.array(extensionPermissionSchema).max(20)
}).strict()
export type ExtensionPermissionsInput = z.infer<typeof extensionPermissionsInputSchema>

export const extensionHostCommandInputSchema = z.object({
  /** When present, the command must belong to that running extension. */
  id: idSchema.optional(),
  command: z.string().min(1).max(120),
  args: z.array(z.unknown()).max(10).optional()
}).strict()
export type ExtensionHostCommandInput = z.infer<typeof extensionHostCommandInputSchema>

export const extensionHostCommandResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ value: z.unknown() }).strict() }).strict(),
  z.object({ ok: z.literal(false), error: errorSchema }).strict()
])
export type ExtensionHostCommandResult = z.infer<typeof extensionHostCommandResultSchema>
