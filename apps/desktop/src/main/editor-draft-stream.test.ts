import { describe, expect, it, vi } from 'vitest'
import { EditorDraftStream, readDraft } from './editor-draft-stream'

describe('in-progress file proposals', () => {
  it('decodes incomplete escaped content without interpreting code as JSON fields', () => {
    const text = 'a\n"quoted" } {"path":"bad"} \\'
    const source = JSON.stringify({ files: [{ action: 'modify', path: 'src/a.ts', content: text }] })
    expect(readDraft(source.slice(0, -4))).toMatchObject({ path:'src/a.ts', text })
    expect(readDraft(source)).toMatchObject({ text })
  })
  it('follows the newest file and retains the real source range', () => {
    const ops = [{ op:'CREATE_FILE', path:'first.ts', content:'a' }, { op:'REPLACE_RANGE', path:'src/b.ts', start:{line:7,column:1}, end:{line:9,column:1}, text:'partial' }]
    expect(readDraft(JSON.stringify({ops}).slice(0,-4))).toEqual({path:'src/b.ts',kind:'range',text:'partial',line:7,endLine:9})
  })
  it.each(['../.env','C:/Windows/test','/root/test','a/../b','a\\\\b/../c'])('refuses non-workspace paths %s', path => {
    expect(readDraft(JSON.stringify({ops:[{op:'CREATE_FILE',path,content:'a'}]}))).toBe(null)
  })
  it('clears only its own stream on completion or cancellation', () => {
    const emit = vi.fn()
    const stream = new EditorDraftStream('workspace','turn',emit)
    stream.append('')
    stream.append('{"files":[{"path":"a.ts","action":"create","content":"const')
    expect(emit).toHaveBeenCalledTimes(1)
    stream.end()
    expect(emit.mock.calls[0]?.[0].file.text).toBe('const')
    expect(emit.mock.calls[1]?.[0]).toEqual({type:'ai-draft',workspace:'workspace',id:'turn',file:null})
  })
})
