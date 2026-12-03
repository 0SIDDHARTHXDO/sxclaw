/**
 * Session J — sandbox API tests for Uri, workspace.fs, output, prompts and webviews.
 * These run the real vm sandbox with recorded hooks; no renderer is involved.
 */

import { describe, expect, it } from 'vitest'
import { createExtensionSandbox, type Sandbox, type SandboxHooks } from './extension-sandbox'

const baseHooks = (): SandboxHooks => ({
  notification: () => undefined,
  status: () => undefined,
  log: () => undefined,
  readFile: async () => ''
})

describe('Session J sandbox APIs', () => {
  it('implements file URI parsing/joining and confines workspace.fs to granted hooks', async () => {
    let sandbox: Sandbox | null = null
    const seen: string[] = []
    const source = `
      const vscode = require('vscode')
      exports.activate = (context) => {
        context.subscriptions.push(vscode.commands.registerCommand('j.uri', async () => {
          const folder = vscode.workspace.workspaceFolders[0]
          const uri = vscode.Uri.joinPath(folder.uri, 'src', 'main.ts')
          const bytes = await vscode.workspace.fs.readFile(uri)
          const stat = await vscode.workspace.fs.stat(folder.uri)
          const entries = await vscode.workspace.fs.readDirectory(folder.uri)
          let write = 'allowed'
          try { await vscode.workspace.fs.writeFile(uri, new Uint8Array([1])) } catch (error) { write = error.message }
          return JSON.stringify({
            scheme: uri.scheme,
            path: uri.path,
            fsPath: uri.fsPath,
            text: uri.toString(),
            parsed: vscode.Uri.parse(uri.toString()).path,
            bytes: new TextDecoder().decode(bytes),
            stat,
            entries,
            write,
            writable: await vscode.workspace.fs.isWritableFileSystem('file')
          })
        }))
      }
    `
    sandbox = createExtensionSandbox({
      extensionId: 'acme.j',
      source,
      filename: 'extension.js',
      permissions: ['commands', 'workspace-read'],
      workspace: { root: process.platform === 'win32' ? 'C:\\work' : '/work', name: 'work' },
      extensionRoot: process.platform === 'win32' ? 'C:\\ext' : '/ext',
      hooks: {
        ...baseHooks(),
        readFileBytes: async (uri) => {
          seen.push(uri.path)
          return Buffer.from('hello-bytes', 'utf8').toString('base64')
        },
        statUri: async () => ({ type: 2, ctime: 1, mtime: 2, size: 0 }),
        readDirectoryUri: async () => [['src', 2], ['README.md', 1]]
      }
    })
    await sandbox.activate()
    const result = JSON.parse(await sandbox.invoke('j.uri', []) as string) as Record<string, unknown>
    expect(result['scheme']).toBe('file')
    expect(result['text']).toMatch(/^file:\/\/\//u)
    expect(result['parsed']).toBe(result['path'])
    expect(result['bytes']).toBe('hello-bytes')
    expect(result['stat']).toEqual({ type: 2, ctime: 1, mtime: 2, size: 0 })
    expect(result['entries']).toEqual([['src', 2], ['README.md', 1]])
    expect(result['write']).toMatch(/read-only/u)
    expect(result['writable']).toBe(false)
    expect(seen[0]).toMatch(/\/src\/main\.ts$/u)
    await sandbox.deactivate()
  })

  it('creates real output channels, queues before the id, and supports clear/show/dispose', async () => {
    const events: string[] = []
    let createResolve: (id: string) => void = () => undefined
    const source = `
      const vscode = require('vscode')
      exports.activate = (context) => {
        const channel = vscode.window.createOutputChannel('Build Log')
        channel.appendLine('first')
        channel.append('tail')
        channel.show()
        context.subscriptions.push(vscode.commands.registerCommand('j.output', async () => {
          channel.clear()
          channel.appendLine('second')
          return channel.name
        }))
        context.subscriptions.push(vscode.commands.registerCommand('j.dispose', () => channel.dispose()))
      }
    `
    const sandbox = createExtensionSandbox({
      extensionId: 'acme.j',
      source,
      filename: 'extension.js',
      permissions: ['commands', 'output'],
      hooks: {
        ...baseHooks(),
        outputCreate: async (name) => {
          events.push(`create:${name}`)
          return await new Promise<string>((resolve) => { createResolve = resolve })
        },
        outputAppend: async (id, text) => { events.push(`append:${id}:${text.trim()}`) },
        outputClear: async (id) => { events.push(`clear:${id}`) },
        outputShow: async (id) => { events.push(`show:${id}`) },
        outputHide: async (id) => { events.push(`hide:${id}`) },
        outputDispose: async (id) => { events.push(`dispose:${id}`) }
      }
    })
    await sandbox.activate()
    expect(events).toContain('create:Build Log')
    createResolve('channel-1')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toContain('append:channel-1:first')
    expect(events).toContain('append:channel-1:tail')
    expect(events).toContain('show:channel-1')
    await expect(sandbox.invoke('j.output', [])).resolves.toBe('Build Log')
    expect(events).toContain('clear:channel-1')
    await sandbox.invoke('j.dispose', [])
    expect(events).toContain('dispose:channel-1')
    await sandbox.deactivate()
  })

  it('returns real Quick Pick selections and runs the real Input Box validator', async () => {
    const seen: string[] = []
    let sandbox: Sandbox | null = null
    const source = `
      const vscode = require('vscode')
      exports.activate = (context) => {
        context.subscriptions.push(vscode.commands.registerCommand('j.pick', async () => {
          const picked = await vscode.window.showQuickPick(['Alpha', { label: 'Beta', description: 'second' }], { placeHolder: 'pick' })
          return picked && picked.label ? picked.label : 'cancelled'
        }))
        context.subscriptions.push(vscode.commands.registerCommand('j.many', async () => {
          const picked = await vscode.window.showQuickPick(['A', 'B', 'C'], { canPickMany: true })
          return (picked || []).map((item) => item.label || item).join(',')
        }))
        context.subscriptions.push(vscode.commands.registerCommand('j.input', async () => {
          const value = await vscode.window.showInputBox({ validateInput: (text) => text.length < 3 ? 'short' : null })
          return value || 'cancelled'
        }))
      }
    `
    let pickCount = 0
    sandbox = createExtensionSandbox({
      extensionId: 'acme.j',
      source,
      filename: 'extension.js',
      permissions: ['commands', 'ui'],
      hooks: {
        ...baseHooks(),
        quickPick: async (_requestId, items, options) => {
          pickCount += 1
          seen.push(`pick:${items.map((item) => item.label).join(',')}:${options.canPickMany}`)
          return pickCount === 1 ? { selected: [1] } : { selected: [0, 2] }
        },
        inputBox: async (requestId) => {
          seen.push(`validate:${await sandbox?.validateUi(requestId, 'ab')}`)
          return 'abc'
        }
      }
    })
    await sandbox.activate()
    await expect(sandbox.invoke('j.pick', [])).resolves.toBe('Beta')
    await expect(sandbox.invoke('j.many', [])).resolves.toBe('A,C')
    await expect(sandbox.invoke('j.input', [])).resolves.toBe('abc')
    expect(seen).toEqual(['pick:Alpha,Beta:false', 'pick:A,B,C:true', 'validate:short'])
    await sandbox.deactivate()
  })

  it('hosts a webview provider with local resources, two-way messages and disposal', async () => {
    let sandbox: Sandbox | null = null
    const seen: string[] = []
    const source = `
      const vscode = require('vscode')
      exports.activate = (context) => {
        context.subscriptions.push(vscode.window.registerWebviewViewProvider('acme.panel.view', {
          resolveWebviewView(view) {
            const webview = view.webview
            webview.options = { enableScripts: true }
            const script = webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', 'main.js'))
            webview.html = '<!doctype html><html><head></head><body><h1>Ready</h1><script src="' + script + '"></script></body></html>'
            webview.onDidReceiveMessage((message) => {
              webview.postMessage({ type: 'pong', text: 'echo:' + message.text })
            })
            view.onDidChangeVisibility(() => undefined)
            view.onDidDispose(() => undefined)
          }
        }))
      }
    `
    let received: unknown = null
    sandbox = createExtensionSandbox({
      extensionId: 'acme.j',
      source,
      filename: 'extension.js',
      permissions: ['webviews'],
      webviews: ['acme.panel.view'],
      extensionRoot: process.platform === 'win32' ? 'C:\\ext' : '/ext',
      webviewResourceBase: 'http://127.0.0.1:1234/resource/token/',
      webviewCspSource: 'http://127.0.0.1:1234',
      hooks: {
        ...baseHooks(),
        webviewSetHtml: (_viewId, html) => seen.push(html),
        webviewPost: async (_viewId, payload) => { received = payload; return true },
        webviewDisposed: () => seen.push('disposed')
      }
    })
    await sandbox.activate()
    await sandbox.openWebview('acme.panel.view')
    expect(seen[0]).toContain('<h1>Ready</h1>')
    expect(seen[0]).toContain('http://127.0.0.1:1234/resource/token/acme.panel.view/media/main.js')
    sandbox.receiveWebviewMessage('acme.panel.view', { text: 'hi' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(received).toMatchObject({ type: 'pong', text: 'echo:hi' })
    sandbox.webviewVisibility('acme.panel.view', false)
    sandbox.disposeWebview('acme.panel.view')
    expect(seen).toContain('disposed')
    await sandbox.deactivate()
  })

  it('refuses webview resources outside the package and APIs without permission', async () => {
    const source = `
      const vscode = require('vscode')
      exports.activate = (context) => {
        vscode.window.registerWebviewViewProvider('acme.panel.view', {
          resolveWebviewView(view) {
            view.webview.html = '<p>x</p>'
            view.webview.asWebviewUri(vscode.Uri.file('C:/Windows/win.ini'))
          }
        })
      }
    `
    const sandbox = createExtensionSandbox({
      extensionId: 'acme.j',
      source,
      filename: 'extension.js',
      permissions: ['webviews'],
      webviews: ['acme.panel.view'],
      extensionRoot: 'C:\\ext',
      webviewResourceBase: 'http://127.0.0.1:1234/resource/token/',
      webviewCspSource: 'http://127.0.0.1:1234',
      hooks: { ...baseHooks(), webviewSetHtml: () => undefined }
    })
    await sandbox.activate()
    await expect(sandbox.openWebview('acme.panel.view')).rejects.toThrow(/inside this extension package/u)

    const noPermission = createExtensionSandbox({
      extensionId: 'acme.j',
      source: `const vscode = require('vscode'); exports.activate = () => vscode.window.createOutputChannel('x')`,
      filename: 'extension.js',
      permissions: ['commands'],
      hooks: baseHooks()
    })
    await expect(noPermission.activate()).rejects.toThrow(/Permission "output" was not granted/u)
  })
})
