// Provider section (PRD §11.6): a 36 px sticky header naming one provider — a connection dot tinted
// by state, the provider name, its connection label and model count — above that provider's model
// rows. An unreachable provider shows the plain-language hint and Retry / Manage actions, and its
// rows dim to signal they can't be acted on. Presentational: all copy/tokens come from modelsModel.
import { RefreshCw, Settings2 } from 'lucide-react'
import { Button } from '../primitives/Button'
import { ModelRow } from './ModelRow'
import {
  type ProviderSection as ProviderSectionData,
  CONNECTION_TOKEN, PROVIDER_CONNECTION_LABEL, providerRowsDimmed, UNREACHABLE_HINT,
} from './modelsModel'

export interface ProviderSectionProps {
  section: ProviderSectionData
  fastestTps: number
  selectedId?: string | null
  defaultModelIds?: ReadonlySet<string>
  compact?: boolean
  onSelect?: (modelId: string) => void
  onPrimaryAction?: (modelId: string) => void
  onOpenPlacement?: (modelId: string, rect: { left: number; bottom: number; width: number }) => void
  onOpenMenu?: (modelId: string, rect: { left: number; bottom: number; width: number }) => void
  onRetry?: (providerId: string) => void
  onManage?: (providerId: string) => void
}

// @APPEND-PROVIDER

export function ProviderSection(props: ProviderSectionProps): React.JSX.Element {
  const { section, fastestTps, selectedId = null, defaultModelIds, compact = false } = props
  const { onSelect, onPrimaryAction, onOpenMenu, onOpenPlacement, onRetry, onManage } = props
  const { provider, models } = section
  const dimmed = providerRowsDimmed(provider)
  const unreachable = provider.connection === 'unreachable'

  return (
    <section className="ap-provider-section" aria-label={`${provider.name}, ${PROVIDER_CONNECTION_LABEL[provider.connection]}`}>
      <header className="ap-provider-header">
        <span className="ap-provider-ident">
          <span
            className="ap-provider-dot"
            style={{ background: CONNECTION_TOKEN[provider.connection] }}
            data-connection={provider.connection}
            aria-hidden
          />
          <span className="ap-provider-name t-label-m">{provider.name}</span>
          <span className="ap-provider-conn t-mono-xs">{PROVIDER_CONNECTION_LABEL[provider.connection]}</span>
          <span className="ap-provider-count t-mono-xs">{models.length}</span>
        </span>
        {unreachable ? (
          <span className="ap-provider-actions">
            <span className="ap-provider-hint t-body-s">{UNREACHABLE_HINT}</span>
            <Button variant="ghost" size="s" leadingIcon={<RefreshCw size={13} />}
              onClick={() => onRetry?.(provider.id)}>Retry</Button>
            <Button variant="ghost" size="s" leadingIcon={<Settings2 size={13} />}
              onClick={() => onManage?.(provider.id)}>Manage</Button>
          </span>
        ) : null}
      </header>
      <div className="ap-provider-rows" role="list">
        {models.map((model) => (
          <ModelRow
            key={model.id}
            model={model}
            provider={provider}
            fastestTps={fastestTps}
            isDefault={defaultModelIds?.has(model.id) ?? false}
            selected={selectedId === model.id}
            compact={compact}
            dimmed={dimmed}
            onSelect={() => onSelect?.(model.id)}
            onPrimaryAction={() => onPrimaryAction?.(model.id)}
            onOpenPlacement={(rect) => onOpenPlacement?.(model.id, rect)}
            onOpenMenu={(rect) => onOpenMenu?.(model.id, rect)}
          />
        ))}
      </div>
    </section>
  )
}
