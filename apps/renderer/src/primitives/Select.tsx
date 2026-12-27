import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type ChangeEvent, type CSSProperties, type ReactNode, type SelectHTMLAttributes, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { advanceTypeAhead, edgeIndex, nextEnabledIndex } from './menuModel'
import { focusAfterDropdown, useDropdownHost, useDropdownPosition, useDropdownPresence } from './menuPopover'
import { type FieldSize } from './interaction'
import './select-menu.css'

export interface SelectOption {
  value: string
  label: string
  description?: string | undefined
  selectedLabel?: string | undefined
  badge?: string | undefined
  searchText?: string | undefined
  disabled?: boolean | undefined
  icon?: ReactNode
  group?: string | undefined
  groupId?: string | undefined
  title?: string | undefined
  id?: string | undefined
  hidden?: boolean | undefined
  /** Keep this option out of the initial list, while exposing it to search. */
  showOnlyOnSearch?: boolean | undefined
  defaultSelected?: boolean | undefined
}

interface SelectBaseProps {
  options: readonly SelectOption[]
  searchable?: boolean | undefined
  loading?: boolean | undefined
  error?: string | undefined
  onRetry?: (() => void) | undefined
  emptyMessage?: string | undefined
  placeholder?: string | undefined
  disabled?: boolean | undefined
  variant?: 'field' | 'toolbar' | undefined
  size?: FieldSize | undefined
  label?: string | undefined
  toolbarLabel?: string | undefined
  /** Legacy data callback, retained for existing callers. Prefer onValueChange. */
  onChange?: ((value: string | string[]) => void) | undefined
  className?: string | undefined
  id?: string | undefined
  name?: string | undefined
  form?: string | undefined
  required?: boolean | undefined
  autoFocus?: boolean | undefined
  /** Additional ARIA, styling and event attributes on the focusable trigger. */
  triggerProps?: ButtonHTMLAttributes<HTMLButtonElement> | undefined
  onSelectionChange?: ((value: string[], event: SyntheticEvent, trigger: HTMLButtonElement) => void) | undefined
  /** Native compatibility: an unspecified single value selects the first enabled option. */
  nativeDefault?: boolean | undefined
}
export type SelectProps = SelectBaseProps & (
  | { multiple?: false | undefined; value?: string | undefined; defaultValue?: string | undefined; onValueChange?: ((value: string) => void) | undefined }
  | { multiple: true; value?: string[] | undefined; defaultValue?: string[] | undefined; onValueChange?: ((value: string[]) => void) | undefined }
)

function asArray(value: string | readonly string[] | undefined): string[] { return value === undefined ? [] : typeof value === 'string' ? [value] : [...value] }

export function initialSelectValue(options: readonly SelectOption[], value: string | readonly string[] | undefined, multiple: boolean, nativeDefault: boolean): string[] {
  if (value !== undefined) return asArray(value)
  if (!nativeDefault) return []
  const marked = options.filter((option) => option.defaultSelected).map((option) => option.value)
  if (multiple) return marked
  return marked.length ? marked.slice(-1) : options.filter((option) => !option.disabled).slice(0, 1).map((option) => option.value)
}

function highlightedLabel(label: string, query: string): ReactNode {
  const term = query.trim().toLocaleLowerCase()
  const index = term ? label.toLocaleLowerCase().indexOf(term) : -1
  return index < 0 ? label : <>{label.slice(0, index)}<mark>{label.slice(index, index + term.length)}</mark>{label.slice(index + term.length)}</>
}

export function Select(props: SelectProps): React.JSX.Element {
  const { options, value, defaultValue, multiple = false, searchable, placeholder = 'Select…', disabled = false,
    variant = 'field', size = 'm', label, toolbarLabel, onChange, className, id, name, form, required, autoFocus,
    triggerProps, nativeDefault = false } = props
  const base = useId().replace(/:/g, '')
  const controlled = value !== undefined
  const [inner, setInner] = useState(() => initialSelectValue(options, defaultValue, multiple, nativeDefault))
  const rawSelected = controlled ? asArray(value) : inner
  const selected = nativeDefault && !multiple && !options.some((option) => rawSelected.includes(option.value))
    ? initialSelectValue(options, undefined, false, true) : rawSelected
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLUListElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const validityRef = useRef<HTMLInputElement | null>(null)
  const composing = useRef(false)
  const typed = useRef({ buffer: '', time: 0 })
  const presence = useDropdownPresence(open)
  const host = useDropdownHost(triggerRef, presence.present)
  const position = useDropdownPosition(popRef, host, triggerRef, { matchWidth: true })
  const hasSearchOnly = options.some(option => option.showOnlyOnSearch)
  const useSearch = hasSearchOnly || (searchable ?? options.length > 10)
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return options.filter(option => !option.hidden && (term
      ? [option.label, option.value, option.description, option.searchText, option.group]
        .some(field => field?.toLowerCase().includes(term))
      : !option.showOnlyOnSearch))
  }, [options, query])
  const noResults = props.emptyMessage ?? (!options.length ? 'No options available'
    : hasSearchOnly && !query.trim() ? 'Search to find a model' : 'No matches')
  const navItems = filtered.map((option) => ({ id: option.value, label: option.label, disabled: Boolean(option.disabled) }))
  const activeIndex = filtered[active] && !filtered[active]?.disabled ? active : edgeIndex(navItems, 'first')
  const listId = `${base}-list`
  const activeId = open && activeIndex >= 0 ? `${base}-opt-${activeIndex}` : undefined
  const triggerId = id ?? `${base}-trigger`
  const close = (restore = false): void => { setOpen(false); if (restore) triggerRef.current?.focus() }
  const show = (edge?: 'first' | 'last'): void => {
    if (disabled || triggerRef.current?.matches(':disabled')) return
    setQuery(''); typed.current = { buffer: '', time: 0 }
    const visible = options.filter((option) => !option.hidden && !option.showOnlyOnSearch)
    const nav = visible.map((option) => ({ id: option.value, label: option.label, disabled: Boolean(option.disabled) }))
    const current = visible.findIndex((option) => selected.includes(option.value) && !option.disabled)
    setActive(edge ? edgeIndex(nav, edge) : current >= 0 ? current : edgeIndex(nav, 'first'))
    setOpen(true)
  }
  const choose = (option: SelectOption, event: SyntheticEvent): void => {
    if (option.disabled || disabled || triggerRef.current?.matches(':disabled') || !open) return
    const next = multiple ? (selected.includes(option.value) ? selected.filter((v) => v !== option.value) : [...selected, option.value]) : [option.value]
    // Native change only fires when selection really changes, with document-order values.
    const ordered = options.filter((candidate) => next.includes(candidate.value)).map((candidate) => candidate.value)
    if (multiple || ordered[0] !== selected[0]) {
      if (!controlled) setInner(ordered)
      onChange?.(multiple ? ordered : ordered[0] ?? '')
      if (props.multiple) props.onValueChange?.(ordered)
      else props.onValueChange?.(ordered[0] ?? '')
      if (triggerRef.current) props.onSelectionChange?.(ordered, event, triggerRef.current)
    }
    if (!multiple) close(true)
  }

  useEffect(() => { if (disabled) close() }, [disabled])
  useEffect(() => {
    const owner = triggerRef.current?.form
    if (!owner) return
    const reset = (event: Event): void => {
      queueMicrotask(() => {
        if (event.defaultPrevented) return
        if (!controlled) setInner(initialSelectValue(options, defaultValue, multiple, nativeDefault))
        setOpen(false); setQuery('')
      })
    }
    owner.addEventListener('reset', reset)
    return () => owner.removeEventListener('reset', reset)
  }, [options, defaultValue, multiple, nativeDefault, controlled, form])
  useLayoutEffect(() => {
    if (open && host && position.visibility === 'visible') (useSearch ? searchRef.current : listRef.current)?.focus({ preventScroll: true })
  }, [open, host, useSearch, position.visibility])
  useEffect(() => {
    if (!open) return
    const down = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || popRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return
      close()
    }
    const focus = (event: FocusEvent): void => {
      if (event.target instanceof Node && !popRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) close()
    }
    document.addEventListener('pointerdown', down, true); document.addEventListener('focusin', focus)
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('focusin', focus) }
  }, [open])
  useLayoutEffect(() => {
    if (open && host && activeIndex >= 0) document.getElementById(`${base}-opt-${activeIndex}`)?.scrollIntoView({ block: 'nearest' })
  }, [open, host, activeIndex, base, query])

  const onListKey = (event: React.KeyboardEvent): void => {
    if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
    const editing = event.target === searchRef.current
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
    if (event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); close(); focusAfterDropdown(triggerRef.current, event.shiftKey); return }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); event.stopPropagation(); setActive(nextEnabledIndex(navItems, activeIndex, event.key === 'ArrowDown' ? 1 : -1)); return
    }
    if (!editing && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault(); event.stopPropagation(); setActive(edgeIndex(navItems, event.key === 'Home' ? 'first' : 'last')); return
    }
    if (event.key === 'Enter' || (!editing && event.key === ' ')) {
      if (event.target instanceof Element && event.target.closest('button')) return
      event.preventDefault(); event.stopPropagation()
      const option = filtered[activeIndex]
      if (option) choose(option, event)
      return
    }
    if (!editing && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      const time = Date.now()
      const next = advanceTypeAhead(navItems, time - typed.current.time < 650 ? typed.current.buffer : '', event.key, activeIndex)
      typed.current = { buffer: next.buffer, time }
      if (next.index >= 0) setActive(next.index)
    }
  }
  const selectedOptions = options.filter((option) => selected.includes(option.value))
  const triggerText = multiple && selectedOptions.length > 1 ? `${selectedOptions.length} selected` : selectedOptions[0]?.selectedLabel ?? selectedOptions[0]?.label ?? placeholder
  const hasValue = selectedOptions.length > 0
  const popupName = triggerProps?.['aria-label'] ?? label
  const popupLabelledBy = triggerProps?.['aria-labelledby'] ?? (popupName ? undefined : triggerId)
  const valid = multiple ? selectedOptions.length > 0 : selectedOptions.length > 0 && !(selectedOptions[0]?.value === '' && options[0]?.value === '')
  const renderOption = (option: SelectOption, index: number): React.JSX.Element => (
    <li key={`${option.value}-${index}`} id={`${base}-opt-${index}`} data-value={option.value} role="option" aria-selected={selected.includes(option.value)} aria-disabled={option.disabled || undefined}
      title={option.title} className={`ap-option${activeIndex === index ? ' is-active' : ''}${selected.includes(option.value) ? ' is-selected' : ''}${option.disabled ? ' is-disabled' : ''}`}
      style={{ '--ap-option-index': Math.min(index, 7) } as CSSProperties}
      onPointerMove={() => { if (!option.disabled) setActive(index) }} onMouseDown={(event) => event.preventDefault()} onClick={(event) => choose(option, event)}>
      <span className="ap-option-mark" aria-hidden="true">{multiple ? <span className={`ap-option-check${selected.includes(option.value) ? ' is-on' : ''}`}>{selected.includes(option.value) ? <Check size={12} /> : null}</span> : selected.includes(option.value) ? <Check size={14} /> : null}</span>
      {option.icon ? <span className="ap-option-icon" aria-hidden="true">{option.icon}</span> : null}<span className="ap-option-label">{highlightedLabel(option.label, query)}{option.description && <small className="ap-option-description">{highlightedLabel(option.description, query)}</small>}</span>
      {option.badge && <span className="ap-option-badge">{option.badge}</span>}
    </li>
  )
  const rows: ReactNode[] = []
  for (let index = 0; index < filtered.length;) {
    const option = filtered[index]!
    if (option.group !== undefined) {
      const groupKey = option.groupId ?? option.group
      const groupRows: ReactNode[] = []
      const first = index
      while (index < filtered.length && (filtered[index]!.groupId ?? filtered[index]!.group) === groupKey) { groupRows.push(renderOption(filtered[index]!, index)); index++ }
      rows.push(<li role="presentation" key={`group-${first}`}><ul role="group" aria-label={option.group} className="ap-select-group"><li role="presentation" className="ap-menu-group">{option.group}</li>{groupRows}</ul></li>)
    } else { rows.push(renderOption(option, index)); index++ }
  }
  return <span className={`ap-select${className ? ` ${className}` : ''}`} data-variant={variant} data-size={size}>
    <button {...triggerProps} ref={triggerRef} id={triggerId} data-value={multiple ? JSON.stringify(selected) : selected[0] ?? ''} type="button" form={form} autoFocus={autoFocus} disabled={disabled}
      className={`ap-select-trigger ap-select-trigger--${variant} ap-field-box--${size}${open ? ' is-open' : ''}${hasValue ? ' has-value' : ''}${triggerProps?.className ? ` ${triggerProps.className}` : ''}`}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-label={popupName} aria-invalid={triggerProps?.['aria-invalid']}
      onClick={(event) => { triggerProps?.onClick?.(event); if (!event.defaultPrevented) open ? close(true) : show() }}
      onKeyDown={(event) => {
        triggerProps?.onKeyDown?.(event)
        if (event.defaultPrevented || event.nativeEvent.isComposing) return
        if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); event.stopPropagation(); show(event.key === 'ArrowUp' ? 'last' : undefined) }
      }}>
      {toolbarLabel && variant === 'toolbar' ? <span className="ap-select-prefix">{toolbarLabel}</span> : null}
      <span className={`ap-select-value${hasValue ? '' : ' is-placeholder'}`}>{triggerText}</span><ChevronDown className="ap-select-chev" size={16} aria-hidden="true" />
    </button>
    {name && selectedOptions.filter((option) => !option.disabled).map((option, index) => <input key={`${option.value}-${index}`} type="hidden" name={name} value={option.value} disabled={disabled} form={form} />)}
    {required ? <input ref={validityRef} className="ap-select-validity" type="text" tabIndex={-1} aria-hidden="true" value={valid ? 'selected' : ''} onChange={() => {}} required disabled={disabled} form={form}
      onInvalid={(event) => { event.preventDefault(); triggerRef.current?.focus(); show() }} /> : null}
    {presence.present && host ? createPortal(<div ref={popRef} data-ap-dropdown-popup="true" data-state={presence.phase} inert={!open} aria-hidden={!open || undefined}
      className="ap-menu ap-select-pop ap-dropdown-surface" style={{ ...presence.motionStyle, ...position }} onKeyDown={onListKey}>
      {useSearch ? <div className="ap-select-search"><Search size={14} aria-hidden="true" /><input ref={searchRef} role="combobox" type="text" className="ap-select-search-input" placeholder={hasSearchOnly ? "Search all models…" : "Search…"} value={query}
        aria-label={popupName ? `Filter ${popupName}` : 'Filter options'} aria-controls={listId} aria-expanded={open} aria-autocomplete="list" aria-activedescendant={activeId}
        onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
        onChange={(event) => { setQuery(event.target.value); setActive(-1) }} />{query && <button type="button" className="ap-select-clear" aria-label="Clear search" onClick={() => { setQuery(''); setActive(-1); searchRef.current?.focus() }}><X size={14} /></button>}</div> : null}
      {props.loading && <div className="ap-select-feedback" role="status">Loading options…</div>}
      {props.error && <div className="ap-select-feedback" role="alert">{props.error}{props.onRetry && <button type="button" onClick={props.onRetry}>Retry</button>}</div>}
      <ul ref={listRef} id={listId} role="listbox" tabIndex={useSearch ? undefined : -1} aria-label={popupName} aria-labelledby={popupLabelledBy} aria-multiselectable={multiple || undefined}
        aria-required={required || undefined} aria-busy={props.loading || undefined} aria-activedescendant={useSearch ? undefined : activeId} className="ap-select-list">
        {rows.length ? rows : !props.loading && !props.error ? <li role="presentation" className="ap-select-empty">{noResults}</li> : null}
      </ul>
      {rows.length === 0 && !props.loading && !props.error ? <span role="status" className="ap-select-sr-status">{noResults}</span> : null}
    </div>, host) : null}
  </span>
}

function optionText(children: ReactNode): string {
  return Children.toArray(children).map((child) => typeof child === 'string' || typeof child === 'number' ? String(child) : isValidElement<{ children?: ReactNode }>(child) ? optionText(child.props.children) : '').join('').replace(/\s+/g, ' ').trim()
}
/** JSX options are data only: neither select nor option DOM nodes are ever mounted. */
export function parseSelectOptions(children: ReactNode): SelectOption[] {
  const result: SelectOption[] = []
  let groups = 0
  const visit = (nodes: ReactNode, group?: { label: string; id: string; disabled: boolean; hidden: boolean }): void => {
    Children.forEach(nodes, (child) => {
      if (child == null || typeof child === 'boolean') return
      if (!isValidElement<{ children?: ReactNode; value?: string | number; label?: string; disabled?: boolean; hidden?: boolean; title?: string; selected?: boolean; id?: string; 'data-search-only'?: boolean }>(child)) {
        if (typeof child === 'string' && !child.trim()) return
        throw new Error('NativeSelect children must be option, optgroup, or Fragment elements')
      }
      if (child.type === Fragment) visit(child.props.children, group)
      else if (child.type === 'optgroup') visit(child.props.children, { label: child.props.label ?? '', id: `group-${groups++}`, disabled: Boolean(group?.disabled || child.props.disabled), hidden: Boolean(group?.hidden || child.props.hidden) })
      else if (child.type === 'option') {
        const text = optionText(child.props.children)
        result.push({ value: child.props.value === undefined ? text : String(child.props.value), label: child.props.label ?? text,
          disabled: Boolean(group?.disabled || child.props.disabled), hidden: Boolean(group?.hidden || child.props.hidden), group: group?.label, groupId: group?.id,
          ...(child.props['data-search-only'] ? { showOnlyOnSearch: true } : {}),
          title: child.props.title, id: child.props.id, defaultSelected: child.props.selected })
      } else throw new Error('NativeSelect children must be option, optgroup, or Fragment elements')
    })
  }
  visit(children)
  return result
}

/** Snapshot collections follow native option ordering, with item/namedItem access. */
export function selectEventTarget(options: readonly SelectOption[], values: readonly string[], trigger: EventTarget, attributes: { name?: string | undefined; multiple?: boolean | undefined; required?: boolean | undefined } = {}): HTMLSelectElement {
  const snapshots = options.map((option, index) => ({ value: option.value, id: option.id ?? '', label: option.label, text: option.label, textContent: option.label,
    disabled: Boolean(option.disabled), selected: values.includes(option.value), index }))
  const collection = <T extends { id: string }>(items: T[]): T[] & { item: (index: number) => T | null; namedItem: (name: string) => T | null } =>
    Object.assign(items, { item: (index: number) => items[index] ?? null, namedItem: (name: string) => name ? items.find((item) => item.id === name) ?? null : null })
  const selectedOptions = collection(snapshots.filter((option) => option.selected))
  const overrides = { value: selectedOptions[0]?.value ?? '', selectedOptions, options: collection(snapshots), selectedIndex: snapshots.findIndex((option) => option.selected),
    name: attributes.name ?? '', multiple: attributes.multiple ?? false, required: attributes.required ?? false, type: attributes.multiple ? 'select-multiple' : 'select-one' }
  return new Proxy(trigger, { get(target, property) {
    if (property in overrides) return overrides[property as keyof typeof overrides]
    const result: unknown = Reflect.get(target, property, target)
    return typeof result === 'function' ? result.bind(target) : result
  } }) as HTMLSelectElement
}

export function selectChangeEvent(options: readonly SelectOption[], values: readonly string[], source: SyntheticEvent, trigger: EventTarget = source.currentTarget, attributes: { name?: string | undefined; multiple?: boolean | undefined; required?: boolean | undefined } = {}): ChangeEvent<HTMLSelectElement> {
  const target = selectEventTarget(options, values, trigger, attributes)
  return { ...source, type: 'change', target, currentTarget: target, preventDefault: () => source.preventDefault(), stopPropagation: () => source.stopPropagation(),
    isDefaultPrevented: () => source.isDefaultPrevented(), isPropagationStopped: () => source.isPropagationStopped(), persist: () => source.persist() }
}

export type NativeSelectProps = SelectHTMLAttributes<HTMLSelectElement> & { searchable?: boolean; placeholder?: string }
export function NativeSelect({ children, value, defaultValue, multiple, onChange, size: _nativeSize, name, form, required, disabled, autoFocus, id, searchable, placeholder, ...rest }: NativeSelectProps): React.JSX.Element {
  const options = parseSelectOptions(children)
  const normalize = (input: NativeSelectProps['value']): string | string[] | undefined => input === undefined ? undefined : Array.isArray(input) ? input.map(String) : String(input)
  const common: SelectBaseProps = { options, name, form, required, disabled, autoFocus, id, searchable, placeholder, nativeDefault: true,
    triggerProps: rest as unknown as ButtonHTMLAttributes<HTMLButtonElement>,
    onSelectionChange: (next, event, trigger) => onChange?.(selectChangeEvent(options, next, event, trigger, { name, multiple, required })) }
  return multiple ? <Select {...common} multiple value={value === undefined ? undefined : asArray(normalize(value))} defaultValue={defaultValue === undefined ? undefined : asArray(normalize(defaultValue))} />
    : <Select {...common} value={normalize(value) as string | undefined} defaultValue={normalize(defaultValue) as string | undefined} />
}
