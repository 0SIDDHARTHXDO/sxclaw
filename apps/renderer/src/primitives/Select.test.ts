import { describe, expect, it, vi } from 'vitest'
import { createElement as h, Fragment, type SyntheticEvent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { initialSelectValue, NativeSelect, parseSelectOptions, selectChangeEvent, selectEventTarget, type SelectOption } from './Select'
import { advanceTypeAhead, anchoredPlacement } from './menuModel'

const options: SelectOption[] = [{ value: '', label: 'Choose', disabled: true }, { value: '2', label: 'Two', id: 'two' }, { value: '3', label: 'Three' }]

describe('native compatibility option data', () => {
  it('parses dynamic fragments, numeric and implicit values, labels and inherited disabled groups', () => {
    const result = parseSelectOptions(h(Fragment, null,
      h('option', { value: 2, title: 'Two tooltip' }, 'Two'), false,
      h('optgroup', { label: 'Unavailable', disabled: true }, h('option', { value: 'blocked' }, 'Blocked')),
      [h('option', { key: 'implicit' }, '  Default ', ' value  '), h('option', { key: 'label', value: 'v', label: 'Visible', selected: true }, 'Underlying')],
    ))
    expect(result.map(({ value, label, disabled, group, defaultSelected }) => ({ value, label, disabled, group, defaultSelected }))).toEqual([
      { value: '2', label: 'Two', disabled: false, group: undefined, defaultSelected: undefined },
      { value: 'blocked', label: 'Blocked', disabled: true, group: 'Unavailable', defaultSelected: undefined },
      { value: 'Default value', label: 'Default value', disabled: false, group: undefined, defaultSelected: undefined },
      { value: 'v', label: 'Visible', disabled: false, group: undefined, defaultSelected: true },
    ])
    expect(result[0]?.title).toBe('Two tooltip')
    expect(result[1]?.groupId).toBe('group-0')
    expect(parseSelectOptions(null)).toEqual([])
  })
  it('rejects unsupported children with a precise migration error', () => {
    expect(() => parseSelectOptions(h('div', null, 'Not an option'))).toThrowError('NativeSelect children must be option, optgroup, or Fragment elements')
    expect(() => parseSelectOptions('raw text')).toThrowError('NativeSelect children must be option, optgroup, or Fragment elements')
  })
  it('preserves empty value and multiple defaults without selecting disabled placeholders automatically', () => {
    expect(initialSelectValue(options, undefined, false, true)).toEqual(['2'])
    expect(initialSelectValue(options, '', false, true)).toEqual([''])
    expect(initialSelectValue(options, undefined, true, true)).toEqual([])
    expect(initialSelectValue(options, ['3', '2'], true, true)).toEqual(['3', '2'])
    expect(initialSelectValue(options, undefined, false, false)).toEqual([])
    expect(initialSelectValue([], undefined, false, true)).toEqual([])
    expect(initialSelectValue([{ ...options[1]!, defaultSelected: true }], undefined, true, true)).toEqual(['2'])
  })
})

describe('native change event contract', () => {
  it('provides numeric-string value and document-order selectedOptions including collection access', () => {
    const trigger = Object.assign(new EventTarget(), { id: 'control', form: { id: 'form' }, focus: vi.fn() })
    const target = selectEventTarget(options, ['3', '2'], trigger, { name: 'tools', multiple: true, required: true })
    expect(target.value).toBe('2')
    expect(Number(target.value)).toBe(2)
    expect(Array.from(target.selectedOptions, (option) => option.value)).toEqual(['2', '3'])
    expect(target.selectedOptions.item(0)?.index).toBe(1)
    expect(target.selectedOptions.item(2)).toBeNull()
    expect(target.selectedOptions.namedItem('two')?.value).toBe('2')
    expect(target.selectedOptions.namedItem('2')).toBeNull()
    expect(target.selectedOptions.namedItem('')).toBeNull()
    expect(target.options.length).toBe(3)
    expect(target.selectedIndex).toBe(1)
    expect(target.name).toBe('tools')
    expect(target.multiple).toBe(true)
    expect(target.required).toBe(true)
    expect(target.type).toBe('select-multiple')
    expect(target.id).toBe('control')
    expect(target.form).toBe(trigger.form)
    target.focus()
    expect(trigger.focus).toHaveBeenCalledTimes(1)
    const empty = selectEventTarget(options, [], trigger)
    expect(empty.value).toBe('')
    expect(empty.selectedIndex).toBe(-1)
    expect(empty.selectedOptions.length).toBe(0)
  })
  it('sets both targets to the trigger snapshot rather than the clicked option and forwards cancellation', () => {
    const preventDefault = vi.fn()
    const stopPropagation = vi.fn()
    const source = { type: 'click', currentTarget: new EventTarget(), target: new EventTarget(), nativeEvent: new Event('click'),
      preventDefault, stopPropagation, isDefaultPrevented: () => true, isPropagationStopped: () => true, persist: vi.fn() } as unknown as SyntheticEvent
    const trigger = Object.assign(new EventTarget(), { id: 'trigger' })
    const event = selectChangeEvent(options, ['3'], source, trigger)
    expect(event.type).toBe('change')
    expect(event.currentTarget).toBe(event.target)
    expect(event.currentTarget.id).toBe('trigger')
    expect(event.currentTarget.value).toBe('3')
    expect(event.target.selectedOptions[0]?.label).toBe('Three')
    event.preventDefault(); event.stopPropagation()
    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(stopPropagation).toHaveBeenCalledTimes(1)
    expect(event.isDefaultPrevented()).toBe(true)
    expect(event.isPropagationStopped()).toBe(true)
  })
})

describe('rendered compatibility foundation', () => {
  it('renders no native select, option or optgroup and retains naming, disabled state and successful form values', () => {
    const html = renderToStaticMarkup(h(NativeSelect, { id: 'tool', name: 'tool', form: 'settings', value: 2, 'aria-label': 'Tool', disabled: true },
      h('optgroup', { label: 'Installed' }, h('option', { value: 2 }, 'Two'))))
    expect(html).not.toMatch(/<(?:select|option|optgroup)(?:\s|>)/)
    expect(html).toContain('aria-label="Tool"')
    expect(html).toContain('aria-haspopup="listbox"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('id="tool"')
    expect(html).toContain('type="hidden"')
    expect(html).toContain('name="tool"')
    expect(html).toContain('value="2"')
    expect(html).toContain('disabled=""')
    expect(html).toContain('form="settings"')
  })
  it('submits multiple values in option order, omits disabled options and retains required validation proxy', () => {
    const html = renderToStaticMarkup(h(NativeSelect, { name: 'choices', multiple: true, defaultValue: ['3', 'blocked', '2'], required: true },
      h('option', { value: 2 }, 'Two'), h('option', { value: 'blocked', disabled: true }, 'Blocked'), h('option', { value: 3 }, 'Three')))
    expect(html.match(/type="hidden"[^>]+/g)).toEqual(['type="hidden" name="choices" value="2"/', 'type="hidden" name="choices" value="3"/'])
    expect(html).toContain('3 selected')
    expect(html).toContain('required=""')
    expect(html).toContain('class="ap-select-validity"')
  })
})

describe('dropdown navigation and viewport limits', () => {
  it('cycles repeated letters but matches complete words and skips disabled rows', () => {
    const items = [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Alpine' }, { id: 'c', label: 'Apple', disabled: true }]
    expect(advanceTypeAhead(items, 'a', 'a', 0)).toEqual({ buffer: 'aa', index: 1 })
    expect(advanceTypeAhead(items, 'a', 'l', 1)).toEqual({ buffer: 'al', index: 1 })
    expect(advanceTypeAhead(items, '', 'z', 0)).toEqual({ buffer: 'z', index: -1 })
  })
  it('flips above the actual trigger and clamps horizontally without covering it', () => {
    expect(anchoredPlacement({ left: 950, top: 700, bottom: 730, width: 200, height: 300, viewportWidth: 1000, viewportHeight: 800 })).toEqual({ left: 792, top: 396, above: true })
    expect(anchoredPlacement({ left: -50, top: 10, bottom: 40, width: 200, height: 120, viewportWidth: 300, viewportHeight: 400 })).toEqual({ left: 8, top: 44, above: false })
    expect(anchoredPlacement({ left: 0, top: 0, bottom: 0, width: 500, height: 500, viewportWidth: 200, viewportHeight: 200 })).toEqual({ left: 8, top: 8, above: true })
  })
})
