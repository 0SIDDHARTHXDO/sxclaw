// Only runs in the benchmark's disposable workspace. Inspect a real stopped
// frame before resuming. Never use a launch configuration from disk.
const vscode = require('vscode')
const { join } = require('node:path')
const { performance } = require('node:perf_hooks')
const { readFileSync, writeFileSync, existsSync } = require('node:fs')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

module.exports = async function measureDebug(root) {
  const file = join(root, 'main.js')
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file))
  await vscode.window.showTextDocument(doc, { preview: false })
  const startupMs = Date.now() - Number(process.env.ASTRA_START_MS)
  const bp = new vscode.SourceBreakpoint(new vscode.Location(doc.uri, new vscode.Position(2, 0)))
  vscode.debug.addBreakpoints([bp])
  const rows = []
  try {
    for (const mode of ['cold', 'warm']) {
      let stopped, failure
      const tracker = vscode.debug.registerDebugAdapterTrackerFactory('*', {
        createDebugAdapterTracker(session) {
          return { onDidSendMessage(message) {
            if (message.type === 'event' && message.event === 'stopped' && !stopped)
              stopped = { session, threadId: message.body.threadId }
            if (message.type === 'event' && message.event === 'terminated' && !stopped)
              failure = Error('Debuggee quit before the breakpoint')
          } }
        }
      })
      try {
        const start = performance.now()
        const launched = await vscode.debug.startDebugging(vscode.workspace.workspaceFolders[0], {
          type: 'node', request: 'launch', name: 'Inspect total', program: file,
          console: 'internalConsole', cwd: root, runtimeExecutable: process.env.ASTRA_NODE
        })
        if (!launched) throw Error('Debugger did not start')
        for (let i = 0; i < 600 && !stopped && !failure; i++) await sleep(50)
        if (!stopped) throw failure || Error('No stopped event')
        const { session, threadId } = stopped
        const frame = (await session.customRequest('stackTrace', { threadId, levels: 1 })).stackFrames[0]
        if (frame.line !== 3 || !/[/\\]main\.js$/i.test(frame.source.path)) throw Error('Wrong frame')
        const value = await session.customRequest('evaluate', { frameId: frame.id, expression: 'total', context: 'watch' })
        if (value.result !== '42') throw Error('Wrong total')
        rows.push({ mode, debugMs: Math.round(performance.now() - start), total: 42 })
        await session.customRequest('continue', { threadId })
        for (let i = 0; i < 400 && (vscode.debug.activeDebugSession ||
          !existsSync(join(root,'result')) || readFileSync(join(root,'result'),'utf8') !== '42'.repeat(rows.length)); i++)
          await sleep(50)
        if (vscode.debug.activeDebugSession || readFileSync(join(root,'result'),'utf8') !== '42'.repeat(rows.length))
          throw Error('Failed to resume and finish')
      } finally { tracker.dispose() }
    }
    writeFileSync(join(root, 'sample-ready'), 'ready')
    for (let i=0; i<400 && !existsSync(join(root,'sample-done')); i++) await sleep(50)
    return { version: vscode.version, startupMs, rows }
  } finally { vscode.debug.removeBreakpoints([bp]) }
}
