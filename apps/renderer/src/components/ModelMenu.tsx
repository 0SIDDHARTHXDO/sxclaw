import { useMemo } from 'react'
import type { ModelChoice } from '../chat-options'
import { Select } from '../primitives/Select'

interface ModelMenuProps {
  readonly models: readonly ModelChoice[]
  readonly selectedId: string | null
  readonly onSelect: (id: string) => void
  readonly label: string
  readonly disabled?: boolean
}

/** Chat and desktop tasks share a searchable menu, but keep independent choices. */
export function ModelMenu({
  models,
  selectedId,
  onSelect,
  label,
  disabled
}: ModelMenuProps): React.JSX.Element {
  const options = useMemo(() => models.map(model => ({
    value: model.id,
    label: model.modelName ?? model.model,
    description: model.modelName && model.modelName !== model.model ? model.model : undefined,
    selectedLabel: `${model.label} · ${model.modelName ?? model.model}`,
    group: model.label,
    groupId: model.providerId,
    title: model.label + ' · ' + model.model,
    searchText: model.id,
    showOnlyOnSearch: model.visibleByDefault === false
  })), [models])
  const selected = models.find(model => model.id === selectedId)
  return (
    <Select
      className="model-menu-trigger"
      label={label}
      variant="toolbar"
      toolbarLabel={label}
      value={selectedId ?? ''}
      searchable
      disabled={disabled || models.length === 0}
      placeholder="Choose model"
      options={options}
      triggerProps={{ title: selected ? selected.label + ' · ' + selected.model : label }}
      onValueChange={(id) => {
        if (models.some((model) => model.id === id)) onSelect(id)
      }}
    />
  )
}
