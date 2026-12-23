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
  const options = useMemo(() => {
    const groups = new Map<string, ModelChoice[]>()
    for (const model of models) {
      const group = model.label.split('·')[0]?.trim() || model.label
      if (!groups.has(group)) groups.set(group, [])
      groups.get(group)!.push(model)
    }
    return [...groups.entries()].flatMap(([group, items]) =>
      items.map((model) => ({
        value: model.id,
        label: model.modelName ?? model.model,
        description: `${model.label} · ${model.model}`,
        selectedLabel: `${model.modelName ?? model.model} · ${group}`,
        group,
        searchText: model.id
      }))
    )
  }, [models])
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
      triggerProps={{ title: options.find((option) => option.value === selectedId)?.description ?? label }}
      onValueChange={(id) => {
        if (models.some((model) => model.id === id)) onSelect(id)
      }}
    />
  )
}
