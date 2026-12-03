/**
 * SXCLAW Session J fixture — a real WebviewViewProvider. The host serves this
 * HTML from a tokenised loopback origin; the renderer frames it in a sandbox
 * without same-origin, Node, preload or IDE IPC access.
 */

const vscode = require('vscode')

let currentWebview = null
let extensionUri = null
let channel = null

class InteractiveProvider {
  resolveWebviewView(webviewView) {
    const webview = webviewView.webview
    currentWebview = webview
    webview.options = { enableScripts: true }
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'main.js'))
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'style.css'))
    const nonce = 'fixture'
    webview.html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource} 'nonce-${nonce}'; img-src ${webview.cspSource} data:; connect-src 'none';" />
<link rel="stylesheet" href="${styleUri}" />
<title>Interactive Panel</title>
</head>
<body>
<h1>SXCLAW Interactive Webview</h1>
<p>This HTML is supplied by the extension and rendered in an isolated frame.</p>
<button id="ping" type="button">Ping host · <span id="counter">0</span></button>
<button id="state" type="button">Save webview state</button>
<div id="status">ready</div>
<a id="external" href="https://example.com/outside" target="_blank">External link (blocked)</a>
<script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`
    webview.onDidReceiveMessage((message) => {
      if (message && message.type === 'ping') {
        void webview.postMessage({ type: 'pong', text: `host pong for click ${message.count}`, theme: 'dark' })
        channel.appendLine(`webview ping ${message.count}`)
      }
    })
    webviewView.onDidChangeVisibility(() => {
      channel.appendLine(`visibility ${webviewView.visible}`)
    })
    webviewView.onDidDispose(() => {
      channel.appendLine('webview disposed')
      currentWebview = null
    })
  }
}


exports.activate = (context) => {
  extensionUri = context.extensionUri
  channel = vscode.window.createOutputChannel('Interactive Webview')
  context.subscriptions.push(channel)
  const provider = new InteractiveProvider()
  context.subscriptions.push(vscode.window.registerWebviewViewProvider('sxclawWebview.panel', provider))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawWebview.postAfterClose', async () => {
    const result = currentWebview === null
      ? 'no-webview'
      : (currentWebview.postMessage({ type: 'theme', theme: 'light' }) ? 'delivered' : 'refused')
    channel.appendLine(`postAfterClose -> ${result}`)
    channel.show()
    return result
  }))
  context.subscriptions.push(vscode.commands.registerCommand('sxclawWebview.invalidResource', () => {
    try {
      currentWebview.asWebviewUri(vscode.Uri.file('C:/Windows/win.ini'))
      channel.appendLine('invalidResource -> unexpectedly-allowed')
      channel.show()
      return 'unexpectedly-allowed'
    } catch (error) {
      channel.appendLine(`invalidResource -> refused: ${error.message}`)
      channel.show()
      return `refused: ${error.message}`
    }
  }))
}

exports.deactivate = () => {
  currentWebview = null
  channel = null
}
