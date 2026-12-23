import { describe, it, expect } from 'vitest'
import { effectKey, ObservationWatch, OutcomeJournal, recoveryAdvice } from './operator-decisions'
import type { ActionRequest, ActionResult, WindowInfo } from './types'
const focus = { pid: 20, hwnd: 91, title: 'Private document' } as WindowInfo
const req = (name: string, args: Record<string, unknown> = {}) => ({ name, arguments: args }) as ActionRequest
const observation = (note: string, fields: object = {}) =>
  ({ ok: true, name: 'read_text', note, observation: { focused: focus }, ...fields }) as ActionResult
describe('operator decisions', () => {
  it('prevents an uncertain click from being silently retried with Enter', () => {
    const book = new OutcomeJournal()
    const key = effectKey(req('element_click'), focus)
    book.record(key, observation('timeout', { name: 'element_click', ok: false }))
    expect(book.review(effectKey(req('key', { combo: 'Enter' }), focus), 'key')).toContain('already')
    expect(book.review(effectKey(req('left_click'), { ...focus, hwnd: 92 }), 'left_click')).toBeNull()
    book.record(key, observation('success', { evidenceTier: 'A' }))
    expect(book.review(key, 'key')).toBeNull()
    expect(recoveryAdvice('timeout', true)).toContain('Inspect the destination')
  })
  it('shares a key across input methods without retaining typed strings', () => {
    const args = { text: 'private note 442' }
    const key = effectKey(req('type', args), focus)
    expect(key).toEqual(effectKey(req('fill_field', args), focus))
    expect(key).not.toContain(args.text)
    expect(key).not.toEqual(effectKey(req('type', { text: 'other' }), focus))
    expect(effectKey(req('read_text'), focus)).toBeNull()
  })
  it('asks for a new approach before halting an unchanged two-tool loop', () => {
    const watch = new ObservationWatch()
    const turns = Array.from({ length: 7 }, (_, i) => watch.record(String(i % 2), observation('unchanged')))
    expect(turns).toEqual([null, null, null, null, null, 'adapt', 'stalled'])
    expect(watch.record('1', observation('new content'))).toBeNull()
    expect(watch.record('1', observation('new content', { name: 'wait' }))).toBeNull()
    expect(watch.record('1', observation('new content'))).toBeNull()
  })
  it('ignores transient handles but recognizes real progress', () => {
    const watch = new ObservationWatch()
    const read = (id: number) => watch.record('find', observation('[' + id + '] Submit', { name: 'find_element' }))
    expect([read(1), read(2), read(3)]).toEqual([null, null, 'adapt'])
    expect(watch.record('find', observation('Done'))).toBeNull()
    watch.reset()
    expect(read(4)).toBeNull()
  })
})
