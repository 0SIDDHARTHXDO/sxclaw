// Runs inside the sandboxed webview. acquireVsCodeApi is provided by the host bridge.
const vscode = acquireVsCodeApi()
const status = document.getElementById('status')
const counter = document.getElementById('counter')
let clicks = 0
window.addEventListener('message', (event) => {
  const data = event.data
  if (data && data.type === 'pong') status.textContent = data.text
  if (data && data.type === 'theme') document.body.dataset.theme = data.theme
})
document.getElementById('ping').addEventListener('click', () => {
  clicks += 1
  counter.textContent = String(clicks)
  status.textContent = 'waiting for host…'
  vscode.postMessage({ type: 'ping', count: clicks })
})
document.getElementById('state').addEventListener('click', () => {
  vscode.setState({ clicks })
  status.textContent = 'state saved in this webview'
})
