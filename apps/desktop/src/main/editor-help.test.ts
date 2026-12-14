import { describe, expect, it } from 'vitest'
import { localFixes, signatureHelp } from './editor-help'
const point = {line: 0, character: 3}
const edits = [{range: { start: point, end: point }, newText: 'value'}]
const same = (uri: string) => uri === 'local'
const valid = {title: 'Fix name', edit: {changes: {local: edits}}}
describe('language server editor help', () => {
  it('projects UTF-16 signature spans including overload selection', () => {
    const result = signatureHelp({signatures: [{ label: 'read()' }, { label: 'read(path)', parameters: [{label: [5, 9]}] }], activeSignature: 1})
    expect(result?.activeSignature).toBe(1)
    expect(result?.signatures[1]?.parameters).toEqual([{label: 'path'}])
    expect(signatureHelp({ signatures: [] })).toBeUndefined()
  })
  it('accepts only complete, local edits and converts coordinates once', () => {
    expect(localFixes([valid], same, 1)[0]?.edits[0]).toMatchObject({startLineNumber: 1, startColumn: 4, text: 'value'})
    expect(localFixes([{...valid, command: {command: 'other'}}, {...valid, disabled: {}},
      {title: 'Partial', edit: {changes: {local: edits, foreign: edits}}},
      {title: 'Stale', edit: {documentChanges: [{textDocument: {uri:'local',version:0}, edits}]}}], same, 1)).toEqual([])
  })
  it('strips empty TS follow-up wrappers but rejects actual commands', () => {
    const wrap = (commands: unknown[]) => ({...valid, command:{command:'_typescript.applyCodeActionCommand', arguments:[{action:{commands}}]}})
    expect(localFixes([wrap([]), wrap([{type:'install package'}])], same, 1)).toHaveLength(1)
  })
  it('limits replies and accepts current documentChanges', () => {
    const current = {title: 'Name', edit: {documentChanges: [{textDocument: {uri:'local',version:1}, edits}]}}
    expect(localFixes(Array(100).fill(current), same, 1)).toHaveLength(24)
  })
})
