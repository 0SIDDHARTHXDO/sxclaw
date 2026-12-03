/**
 * Theme-aware icon rendering for contributed UI.
 *
 * A contributed icon is either a package-relative image (served securely as a data URL)
 * or a ThemeIcon name (mapped to a built-in vector glyph that inherits `currentColor`,
 * so light/dark and active states stay correct). Unknown theme names get a neutral dot;
 * nothing here accepts HTML or arbitrary CSS.
 */

import {
  BookOpen,
  Box,
  Braces,
  Bug,
  Check,
  Circle,
  CircleDot,
  Code2,
  Database,
  File,
  FileText,
  Folder,
  FolderOpen,
  GitBranch,
  Globe,
  Hash,
  Layers,
  ListTree,
  Package,
  Palette,
  Play,
  Plug,
  RefreshCw,
  Rocket,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  SquareFunction,
  Terminal,
  Type,
  Wrench,
  Zap,
  type LucideIcon
} from 'lucide-react'
import type { ExtensionTreeIcon } from '@openassist/shared-contracts'
import { useExtensionAsset } from './extension-assets'

const THEME_ICONS: Readonly<Record<string, LucideIcon>> = {
  file: File,
  'file-text': FileText,
  folder: Folder,
  'folder-opened': FolderOpen,
  'folder-open': FolderOpen,
  'symbol-file': File,
  'symbol-folder': Folder,
  'symbol-method': SquareFunction,
  'symbol-function': SquareFunction,
  'symbol-class': Braces,
  'symbol-namespace': Layers,
  'symbol-module': Box,
  'symbol-package': Package,
  'symbol-property': Hash,
  'symbol-variable': Type,
  'symbol-constant': Hash,
  'symbol-enum': ListTree,
  'symbol-structure': Layers,
  'symbol-key': Hash,
  'symbol-boolean': Check,
  'symbol-color': Palette,
  'symbol-event': Zap,
  'symbol-operator': Code2,
  'symbol-array': ListTree,
  'symbol-number': Hash,
  'symbol-string': Type,
  check: Check,
  'check-all': Check,
  play: Play,
  refresh: RefreshCw,
  sync: RefreshCw,
  gear: Settings,
  settings: Settings,
  rocket: Rocket,
  server: Server,
  database: Database,
  terminal: Terminal,
  globe: Globe,
  'git-branch': GitBranch,
  bug: Bug,
  'shield-check': ShieldCheck,
  sparkles: Sparkles,
  wrench: Wrench,
  plug: Plug,
  package: Package,
  layers: Layers,
  'list-tree': ListTree,
  circle: Circle,
  'circle-filled': CircleDot,
  'circle-outline': CircleDot,
  'primitive-dot': CircleDot,
  'code': Code2,
  'book': BookOpen
}

export const themeIconName = (raw: string | null | undefined): string | null => {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.startsWith('$(') && trimmed.endsWith(')')) return trimmed.slice(2, -1).slice(0, 80)
  return null
}

export const themeIconFor = (name: string | null | undefined): LucideIcon => {
  if (name === null || name === undefined) return CircleDot
  return THEME_ICONS[name.toLowerCase()] ?? CircleDot
}

export function ExtensionIcon({
  icon,
  extensionId,
  size = 14,
  className
}: {
  readonly icon: ExtensionTreeIcon | null
  readonly extensionId: string
  readonly size?: number
  readonly className?: string
}): React.JSX.Element {
  const assetPath = icon?.kind === 'asset' ? icon.value : null
  const source = useExtensionAsset(extensionId, assetPath)
  if (assetPath !== null && source !== null) {
    return (
      <img
        className={className === undefined ? 'code-ext-icon' : `code-ext-icon ${className}`}
        src={source}
        width={size}
        height={size}
        alt=""
        draggable={false}
        data-icon-kind="asset"
      />
    )
  }
  const Icon = themeIconFor(icon?.kind === 'theme' ? icon.value : null)
  return <Icon className={className === undefined ? 'code-ext-icon' : `code-ext-icon ${className}`} size={size} strokeWidth={1.7} aria-hidden="true" data-icon-kind="theme" />
}

/** A command's `icon` may be `$(name)` (ThemeIcon shorthand) or a package image. */
export function ContributionCommandIcon({
  raw,
  extensionId,
  size = 13
}: {
  readonly raw: string | null
  readonly extensionId: string
  readonly size?: number
}): React.JSX.Element {
  const theme = themeIconName(raw)
  if (theme !== null) {
    const Icon = themeIconFor(theme)
    return <Icon size={size} strokeWidth={1.7} aria-hidden="true" />
  }
  if (raw !== null && /\.(?:png|svg|jpe?g|webp)$/iu.test(raw)) {
    return <ExtensionIcon icon={{ kind: 'asset', value: raw }} extensionId={extensionId} size={size} />
  }
  return <Box size={size} strokeWidth={1.7} aria-hidden="true" />
}
