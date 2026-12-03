import type { UsableProvider } from '../useChat'
import { Select } from '../primitives/Select'

export interface ModelMenuLabels { readonly select: string }
interface ModelMenuProps {
  readonly groups: readonly (readonly [string, readonly UsableProvider[]])[]
  readonly selectedId: string | null
  readonly onSelect: (id: string) => void
  readonly labels: ModelMenuLabels
}

/** Shared custom listbox owns focus, typeahead, portal placement and cache changes. */
export function ModelMenu({ groups, selectedId, onSelect, labels }: ModelMenuProps): React.JSX.Element {
  const models = groups.flatMap(([, items]) => items)
  return <Select className="model-menu-trigger" label={labels.select} value={selectedId ?? ''} searchable
    disabled={models.length === 0} placeholder={labels.select}
    options={groups.flatMap(([group, items]) => items.map(model => ({ value: model.id, label: model.modelName ?? model.model,
      description: `${model.label} · ${model.model}`, selectedLabel: `${model.label} · ${model.modelName ?? model.model}`, group, searchText: model.id })))}
    onValueChange={id => { if (models.some(model => model.id === id)) onSelect(id) }} />
}
