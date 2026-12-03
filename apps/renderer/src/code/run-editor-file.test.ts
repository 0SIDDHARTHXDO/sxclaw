import { describe, expect, it, vi } from 'vitest'
import { runEditorFile, type RunEditorState } from './run-editor-file'

function setup() {
  let state: RunEditorState = {workspaceRevision:1,workspace:{path:'C:/project'},activeTab:'a.js',focusedGroup:'secondary',split:{activeTab:'b.js'},dirty:{'b.js':true}}
  let content = 'new code'
  const run = vi.fn(async (_path: string) => ({ok:true as const}))
  const save = vi.fn(async (_path: string, _content: string) => {state={...state,dirty:{}};return 'saved' as const})
  return {options:{getState:()=>state,readBuffer:()=>content,save,run},setState:(next:Partial<RunEditorState>)=>{state={...state,...next}},edit:()=>{content='newer code'}}
}

describe('running the actual editor file',()=>{
  it('saves and runs the focused split file instead of the primary tab',async()=>{
    const {options}=setup()
    expect(await runEditorFile(options)).toEqual({status:'started'})
    expect(options.save).toHaveBeenCalledWith('b.js','new code')
    expect(options.run).toHaveBeenCalledWith('b.js')
  })
  it.each(['conflict','error'] as const)('does not run stale disk content after %s',async outcome=>{
    const {options}=setup()
    const result=await runEditorFile({...options,save:async()=>outcome})
    expect(result.status).toBe('error');expect(options.run).not.toHaveBeenCalled()
  })
  it('refuses edits made while the save was pending',async()=>{
    const {options,edit}=setup()
    const result=await runEditorFile({...options,save:async()=>{edit();return 'saved'}})
    expect(result.message).toContain('changed while saving');expect(options.run).not.toHaveBeenCalled()
  })
  it('cancels when the workspace switches during save',async()=>{
    const {options,setState}=setup()
    expect(await runEditorFile({...options,save:async()=>{setState({workspace:{path:'C:/other'}});return 'saved'}})).toEqual({status:'cancelled'})
    expect(options.run).not.toHaveBeenCalled()
  })
  it('continues after the file watcher refreshes the same workspace during save',async()=>{
    const {options,setState}=setup()
    expect(await runEditorFile({...options,save:async()=>{setState({workspace:{path:'C:/project'},dirty:{}});return 'saved'}})).toEqual({status:'started'})
    expect(options.run).toHaveBeenCalledWith('b.js')
  })
  it('keeps the requested path when another tab receives focus during save',async()=>{
    const {options,setState}=setup()
    expect(await runEditorFile({...options,save:async()=>{setState({activeTab:'c.js',focusedGroup:'primary',dirty:{}});return 'saved'}})).toEqual({status:'started'})
    expect(options.run).toHaveBeenCalledWith('b.js')
  })
  it('handles unavailable models and transport failures without running',async()=>{
    const {options}=setup()
    expect((await runEditorFile({...options,readBuffer:()=>undefined})).status).toBe('error')
    expect((await runEditorFile({...options,save:async()=>{throw new Error('disconnected')}})).message).toBe('disconnected')
    expect(options.run).not.toHaveBeenCalled()
  })
})
