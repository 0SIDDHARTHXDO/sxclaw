import { guestExec,isGuest,type RemoteTarget as Remote } from './remote-runtime'
import { spawn } from 'node:child_process'
import { extname } from 'node:path'
import { LspClient } from '@openassist/computer-use'
import type { RemoteLanguageInput, RemoteLanguageResult } from '@openassist/shared-contracts'
import { sshCommand, sshFailure, sshFiles } from './ssh-files'

// Never construct a remote shell command from a workspace path or editor text.
const languages = new Map<string, [string, string]>([
  ['.ts',['typescript','typescript-language-server --stdio']],
  ['.tsx',['typescriptreact','typescript-language-server --stdio']],
  ['.js',['javascript','typescript-language-server --stdio']],
  ['.jsx',['javascriptreact','typescript-language-server --stdio']],
  ['.py',['python','pyright-langserver --stdio']],
  ['.c',['c','clangd']], ['.cpp',['cpp','clangd']], ['.cc',['cpp','clangd']],
  ['.cxx',['cpp','clangd']], ['.hpp',['cpp','clangd']], ['.h',['cpp','clangd']],
  ['.go',['go','gopls']], ['.rs',['rust','rust-analyzer']],
  ['.html',['html','vscode-html-language-server --stdio']],
  ['.css',['css','vscode-css-language-server --stdio']],
  ['.jsonc',['jsonc','vscode-json-language-server --stdio']],
  ['.scss',['scss','vscode-css-language-server --stdio']],
  ['.less',['less','vscode-css-language-server --stdio']],
  ['.sh',['shellscript','bash-language-server start']],
  ['.yaml',['yaml','yaml-language-server --stdio']],
  ['.yml',['yaml','yaml-language-server --stdio']],
  ['.pyi',['python','pyright-langserver --stdio']],
  ['.mts',['typescript','typescript-language-server --stdio']],
  ['.cts',['typescript','typescript-language-server --stdio']],
  ['.mjs',['javascript','typescript-language-server --stdio']],
  ['.cjs',['javascript','typescript-language-server --stdio']],
  ['.json',['json','vscode-json-language-server --stdio']]
])
type Live = { path: string[]; handle: string; client: LspClient; uri: string; version: number; close: () => void }
// Servers can escape the same URI differently (spaces, drive letters).
function pathKey(uri:string) {
  try {
    const url = new URL(uri)
    if (url.protocol !== 'file:' || url.host || url.hash || url.search) return uri
    return decodeURIComponent(url.pathname).replace(/^\/[A-Z]:\//u,drive=>drive.toLowerCase())
  } catch { return uri }
}
const fail = (message:string): RemoteLanguageResult => ({kind:'error',message:message.slice(0,512)})

// Only offer paths under the same SSH home. Opening still requires a
// user click and the file helper independently checks every component.
export function remoteDestination(source:string, path:string[], destination:string) {
  const suffix=path.join('/')
  if (!source.startsWith('/') || !source.endsWith('/'+suffix)) return
  const home=source.slice(0,-suffix.length)
  if (!destination.startsWith(home)) return
  const parts=destination.slice(home.length).split('/')
  if (parts.length>48 || parts.some(part=>!part || part.length>255 || part==='.' || part==='..' ||
    /[\\\u0000-\u001f\u007f]/u.test(part))) return
  return parts
}

export class SshLanguages {
  private readonly sessions = new Map<string, Live>()
  private readonly starting = new Map<string,string>()

  async request(remote:Remote, input:RemoteLanguageInput, knownHosts:string, current:()=>boolean):Promise<RemoteLanguageResult> {
    const {sessionId,handle} = input
    const live = this.sessions.get(sessionId)
    if (input.action === 'stop') {
      if (live?.handle === handle) live.close()
      if (this.starting.get(sessionId) === handle) this.starting.delete(sessionId)
      return {kind:'ready', name:''}
    }
    if (!current()) return fail('Remote session closed.')
    if (input.action === 'start') {
      const spec = languages.get(extname(input.path.at(-1)!).toLowerCase())
      if (!spec) return fail('No remote language server is configured for this file type.')
      if (this.starting.has(sessionId)) return fail('Wait for the previous connection to finish.')
      const [language, command] = spec
      this.starting.set(sessionId, handle)
      live?.close()
      const pending = () => current() && this.starting.get(sessionId) === handle
      try {
        const file = await sshFiles(remote,{sessionId,path:input.path},knownHosts,pending)
        if (!pending()) return fail('Connection cancelled.')
        if (file.kind === 'error') return file
        if (file.kind !== 'file' || !file.uri?.startsWith('file:///') || /[?#]/u.test(file.uri)) return fail('Reopen a regular file in Remote files.')
        const uri = file.uri
        const rootUri = uri.slice(0,uri.lastIndexOf('/')+1)
        const {client:exe,args} = isGuest(remote)?guestExec(remote,command.split(' ')):sshCommand(remote,knownHosts)
        if(!isGuest(remote))args.push('exec ' + command)
        const child = spawn(exe,args,{windowsHide:true,cwd:process.platform==='win32'?process.env.SystemRoot:'/tmp'})
        let stderr = ''
        child.stderr.setEncoding('utf8').on('data', text => { stderr = (stderr + text).slice(-4096) })
        child.stdin.on('error',()=>child.kill())
        const close = () => {
          clearInterval(guard)
          if (this.sessions.get(sessionId)?.handle === handle) this.sessions.delete(sessionId)
          if (child.exitCode === null && !child.killed) child.kill()
        }
        const guard = setInterval(()=>{if(!current()) close()},500)
        child.once('close', close)
        const client = new LspClient({
          send: data => { if (!child.stdin.destroyed) child.stdin.write(data) },
          onData: receive => child.stdout.on('data',receive),
          onClose: fn => {child.once('error',fn);child.once('close',fn)},
          dispose: async () => close()
        },command)
        const session = {handle,client,uri,path:input.path,version:1,close}
        this.sessions.set(sessionId,session)
        try {
          const hello = await client.request('initialize',{
            processId:null,rootUri,workspaceFolders:[{uri:rootUri,name:'Remote folder'}],
            capabilities:{textDocument:{hover:{contentFormat:['plaintext']},completion:{completionItem:{snippetSupport:false}},
              publishDiagnostics:{relatedInformation:false},definition:{linkSupport:false}}}
          },{timeoutMs:20000}) as {capabilities?:Record<string,unknown>}
          if (!pending() || this.sessions.get(sessionId) !== session) {close();return fail('Connection cancelled.')}
          client.setCapabilities(hello.capabilities ?? {})
          client.notify('initialized',{})
          client.openDocument(uri,language,file.text,1)
          return {kind:'ready',name:command.split(' ')[0]!}
        } catch {
          close()
          return fail(sshFailure(stderr) ?? ('Could not start ' + command + '. Install it on the remote host and check the non-interactive PATH.'))
        }
      } finally {
        if (this.starting.get(sessionId) === handle) this.starting.delete(sessionId)
      }
    }
    if (!live || live.handle !== handle || live.client.closed) return fail('Remote language server disconnected. Reconnect from the file footer.')
    const { client, uri } = live
    try {
      if (input.action === 'change') {
        if (input.version > live.version) {
          live.version = input.version
          client.changeDocument(uri,input.text,input.version)
        }
      } else if (input.action === 'saved') {
        client.notify('textDocument/didSave',{textDocument:{uri}})
      } else if (input.action === 'diagnostics') {
        return {kind:'diagnostics',version:live.version,items:client.allDiagnostics().filter(d=>pathKey(d.uri) === pathKey(uri)).slice(0,150).map(d=>({
          start:{line:d.line,character:d.character},end:d.end ?? {line:d.line,character:d.character+1},
          severity:d.severity,message:d.message.slice(0,2000)
        }))}
      } else if (input.action === 'hover') {
        const text = client.supports('hover') ? await client.hover(uri,input.position,{timeoutMs:4000}) : ''
        return {kind:'hover',text:(text ?? '').slice(0,8000)}
      } else if (input.action === 'definition') {
        const [target] = client.supports('definition') ?
          await client.definition(uri,input.position,{timeoutMs:4000}) : []
        if (target) {
          const position = {line:target.line,character:target.character}
          const source = pathKey(uri)
          const dest = pathKey(target.uri)
          if (source === dest) return {kind:'definition',position}
          const path=remoteDestination(source,live.path,dest)
          if(path) return {kind:'definition',position,path}
        }
        return {kind:'definition',position:null}
      } else if (input.action === 'references') {
        const refs = client.supports('references') ? await client.references(uri,input.position,true,{timeoutMs:6000}) : []
        return {kind:'references',positions:refs.filter(d=>pathKey(d.uri)===pathKey(uri)).slice(0,500)
          .map(d=>({line:d.line,character:d.character}))}
      } else if (input.action === 'symbols') {
        const symbols = client.supports('documentSymbol') ? await client.documentSymbols(uri,{timeoutMs:6000}) : []
        return {kind:'symbols',items:symbols.slice(0,250).map(s=>({name:s.name.slice(0,255),position:{line:s.line,character:s.character}}))}
      } else if (input.action === 'completion') {
        if (!client.supports('completion')) return {kind:'completion',labels:[]}
        const result = await client.request('textDocument/completion',{textDocument:{uri},position:input.position},{timeoutMs:5000}) as {items?:unknown[]}|null
        const items:unknown[] = Array.isArray(result) ? result : result?.items ?? []
        const labels = items.map(i=>(i as {label?:unknown})?.label)
          .filter((label):label is string=>typeof label==='string' && label.length<=240 && !/[\x00-\x1F]/u.test(label))
        return {kind:'completion',labels:[...new Set(labels)].slice(0,150)}
      }
      return {kind:'ready',name:client.serverName}
    } catch {
      return fail('Remote language request failed. Check the remote connection and restart language tools.')
    }
  }
}
