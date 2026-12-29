import { afterEach, expect, it, vi } from 'vitest'
import { connectLanguage } from './remote-language'

afterEach(() => vi.unstubAllGlobals())

it('waits for acknowledged edits, coalesces typing and drops stale symbols and saves', async () => {
  let revision = 1
  let release = () => {}
  const blocked = new Promise<void>(resolve => { release = resolve })
  const actions: string[] = []
  const remoteLanguage = vi.fn(async (request: {action:string; text?:string}) => {
    actions.push(request.text ?? request.action)
    if (request.action === 'start') return {kind:'ready', name:'Test'}
    if (request.text === 'draft2') await blocked
    if (request.action === 'diagnostics') return {kind:'diagnostics', version:2, items:[]}
    return {kind:'ok'}
  })
  vi.stubGlobal('window', {desktopApi:{codeterm:{remoteLanguage}}})
  const dispose = vi.fn()
  let symbols!: { provideDocumentSymbols:(doc:unknown,token:object)=>Promise<unknown> }
  const register = () => ({dispose})
  const monaco = {editor:{setModelMarkers:vi.fn()}, MarkerSeverity:{}, languages:{
    registerHoverProvider:register, registerDefinitionProvider:register, registerReferenceProvider:register,
    registerCompletionItemProvider:register,
    registerDocumentSymbolProvider:(_:unknown, provider:typeof symbols) => { symbols=provider; return {dispose} }
  }}
  const model = {getVersionId:()=>revision,getValue:()=>'draft'+revision,getLanguageId:()=>'typescript',
    uri:{scheme:'sxclaw-ssh'},onDidChangeContent:register,isDisposed:()=>false}
  const report = vi.fn()
  const connection = connectLanguage({monaco} as never,model as never,'session',['app.ts'],report,vi.fn())
  try {
    await vi.waitFor(()=>expect(report).toHaveBeenCalledWith('Connected · Test'))
    revision = 2
    const old = connection.saved()
    const query = symbols.provideDocumentSymbols(model,{})
    revision = 3
    const intermediate = connection.saved()
    revision = 4
    const latest = connection.saved()
    expect(actions.at(-1)).toBe('draft2')
    release()
    await Promise.all([old,intermediate,latest])
    expect(await query).toEqual([])
    expect(actions.slice(-3)).toEqual(['draft2','draft4','saved'])
  } finally { connection.close() }
  expect(actions.at(-1)).toBe('stop')
  expect(dispose).toHaveBeenCalledTimes(6)
})
