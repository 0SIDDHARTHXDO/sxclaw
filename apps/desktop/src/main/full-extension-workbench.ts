import { startSshHost, type HostTarget, type SshVsix } from './ssh-workbench'
import { containerIcon, sidebarViews, publisherLabel, type SidebarView } from './extension-sidebar'
import { extensionLink } from './extension-link'
import { extensionSecrets } from './extension-secrets'
import { app, BrowserWindow, dialog, shell, WebContentsView, safeStorage } from 'electron'
import { spawn, execFile } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, isAbsolute, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { sanitiseEnv, terminateProcessTree } from './process-utils'
import type { ExtensionHostManager } from './extension-host-manager'

const runtime = () => app.isPackaged ? join(process.resourcesPath, 'code-workbench') : join(app.getAppPath(), 'build', 'code-workbench')
export async function runtimeVersion(): Promise<string | null> {
  try {
    const metadata = JSON.parse(await readFile(join(runtime(), 'package.json'), 'utf8'))
    return typeof metadata.version === 'string' ? metadata.version : null
  } catch { return null }
}
const dataDir = () => join(app.getPath('userData'), 'code-workbench')
type Row = {id: string; name: string; version: string; icon?: string; hasCommands?: boolean; sidebarViews?: SidebarView[]}

function inside(parent: string, file: string): boolean {
  const name = relative(parent, file)
  return Boolean(name) && name !== '..' && !name.startsWith('..\\') && !name.startsWith('../') && !isAbsolute(name)
}

// Read the compatibility host's installed index without activating publisher code.
export async function runtimePackages(): Promise<Row[]> {
  const root = join(dataDir(), 'extensions')
  const registry = await readFile(join(root, 'extensions.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '[]'
    throw error
  })
  const entries: unknown = JSON.parse(registry)
  if (!Array.isArray(entries)) throw new Error('The installed extension index is invalid.')
  const rows: Row[] = []
  for (const entry of entries) {
    const id = entry?.identifier?.id
    const dir = entry?.relativeLocation
    if (typeof id !== 'string' || typeof dir !== 'string' || !dir || basename(dir) !== dir) continue
    const packageRoot = await realpath(join(root, dir)).catch(() => '')
    if (!packageRoot || !inside(root, packageRoot)) continue
    const manifestPath = await realpath(join(packageRoot, 'package.json')).catch(() => '')
    if (!manifestPath || !inside(packageRoot, manifestPath)) continue
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
      let messages: unknown
      const nls = await realpath(join(packageRoot,'package.nls.json')).catch(()=>'')
      if (nls && inside(packageRoot,nls)) {
        try {
          const info = await stat(nls)
          if (info.isFile() && info.size <= 1024 * 1024) messages = JSON.parse((await readFile(nls,'utf8')).replace(/^\uFEFF/u,''))
        } catch { /* Fall back to publisher IDs if language data is unavailable. */ }
      }
      const name = publisherLabel(manifest.displayName,messages) || id
      const row: Row = {id, name, version: String(entry.version)}
      const contributions = manifest.contributes
      row.sidebarViews = sidebarViews(contributions, name, messages)
      row.hasCommands = (Array.isArray(contributions?.customEditors) && contributions.customEditors.length > 0)
        || Object.values(contributions?.views ?? {}).some(group => Array.isArray(group) && group.length > 0)
        || Array.isArray(contributions?.commands) &&
        manifest.contributes.commands.some((item: {command?: unknown} | null) => typeof item?.command === 'string' && !item.command.startsWith('_'))
      // Some publishers only provide an activity-bar SVG. Serve bytes as
      // an image, never inject publisher SVG markup into the desktop DOM.
      for (const source of [manifest.icon, containerIcon(contributions, row.sidebarViews[0]?.id)]) {
        if (typeof source !== 'string' || source.length > 300 || isAbsolute(source) || source.includes(':')) continue
        const candidate = join(packageRoot,source)
        if (!inside(packageRoot,candidate)) continue
        const icon = await realpath(candidate).catch(() => '')
        if (!icon || !inside(packageRoot,icon)) continue
        const mime = ({'.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'} as Record<string,string>)[extname(icon).toLowerCase()]
        const info = mime && await stat(icon).catch(()=>null)
        if (!info || !info.isFile() || !info.size || info.size > 512 * 1024) continue
        const bytes = await readFile(icon).catch(()=>null)
        if (!bytes) continue
        row.icon = 'data:' + mime + ';base64,' + bytes.toString('base64')
        break
      }
      rows.push(row)
    } catch { /* A package removed during this read disappears on refresh. */ }
  }
  return rows.sort((a,b) => a.name.localeCompare(b.name))
}
interface Engine {
  dockId?: string | undefined
  requestPanelClose: () => Promise<void>
  folder: string; current: () => boolean; ready: Promise<string>; close: () => void; busy: boolean
  workspace: () => Promise<void>; syncPrompt: () => Promise<void>; hidePrompt: () => void; showPanel: (tree: string, actions?: string[]) => Promise<void>; panelVisible: () => boolean
}
const engines = new Map<number, Engine>()

export async function closeExtensionDock(owner: BrowserWindow, id: string) {
  const engine = engines.get(owner.id)
  if (!engine || engine.dockId !== id) return
  if (engine.busy) engine.close()
  else await engine.requestPanelClose()
  if (engines.get(owner.id) === engine) throw Error('The extension is still open. Save your work before switching.')
}

type ExpectedExtension = {id: string; version: string}

export async function installRuntimePackage(file: string, environment: NodeJS.ProcessEnv, expected: ExpectedExtension) {
  await changeRuntimePackage('--install-extension', file, environment, expected)
}

export async function uninstallRuntimePackage(id: string, environment: NodeJS.ProcessEnv) {
  if (!/^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9._-]*$/i.test(id) || !(await runtimePackages()).some(row => row.id === id)) {
    throw new Error('Refresh the installed packages and choose an installed extension.')
  }
  await changeRuntimePackage('--uninstall-extension', id, environment)
}

let changingPackages = false
async function changeRuntimePackage(operation: '--install-extension' | '--uninstall-extension', value: string, environment: NodeJS.ProcessEnv, expected?: ExpectedExtension) {
  if (changingPackages || [...engines.values()].some(engine => engine.busy || engine.panelVisible())) {
    throw new Error('Wait for the current extension operation to finish, then try again.')
  }
  changingPackages = true
  try {
    await promisify(execFile)(join(runtime(), 'node.exe'), [join(runtime(), 'out/server-main.js'), '--server-data-dir', dataDir(), operation, value], {windowsHide: true, env: sanitiseEnv(environment), timeout: 120_000})
    for (const engine of engines.values()) engine.close()
    // A successful CLI exit also covers skipped installs and version conflicts.
    // Re-read the same index used by the sidebar before reporting success.
    const installed = await runtimePackages()
    if (expected) {
      const matches = installed.filter(row => row.id.toLowerCase() === expected.id)
      if (!matches.some(row => row.version === expected.version)) {
        const detail = matches.length
          ? 'The installed version is ' + matches.map(row => row.version).join(', ') + '.'
          : 'It may already be bundled with the host or require a different platform.'
        throw new Error(`The extension host skipped ${expected.id} ${expected.version}. ${detail} Check the installed list before retrying.`)
      }
    } else if (operation === '--uninstall-extension' && installed.some(row => row.id === value)) {
      throw new Error(`The extension host still lists ${value}. Close its workspace and retry.`)
    }
  } finally {
    changingPackages = false
  }
}

// Display command UI inside its original isolated session. Extension markup,
 // script and input values never cross the application IPC.
type RemoteHost = {remote:HostTarget; knownHosts:string; path:string[]; vsix?:SshVsix}
function engineFor(owner: BrowserWindow, folder: string, current: () => boolean, environment: NodeJS.ProcessEnv, workspaceMode=false, ssh?:RemoteHost, dockId?:string, account?:string): Engine {
  const key = owner.id
  const old = engines.get(key)
  if (old?.panelVisible() || (old?.busy && (dockId || old.dockId || workspaceMode || old.folder!==folder))) throw Error('Close the active extension view or wait for its command to finish.')
  if (!dockId && !workspaceMode && old?.folder === folder && old.current()) return old
  old?.close()
  const persist = !ssh && account && safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  const client = new WebContentsView({webPreferences: {
    ...(persist ? {preload:join(__dirname,'../preload/extension-storage.cjs')} : {}),
    sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, partition: 'sxclaw-tools-' + randomUUID()}})
  const wc = client.webContents
  let reviewingLink = false
  const canOpenLink = () => !closed && panel && attached && client.getVisible() && current() &&
    !wc.isDestroyed() && !owner.isDestroyed() && owner.isVisible()
  wc.setWindowOpenHandler(({url,postBody}) => {
    const link = extensionLink(url)
    if (link && !postBody && !reviewingLink && canOpenLink()) {
      reviewingLink = true
      void dialog.showMessageBox(owner, {
        type: 'question', title: 'Extension link',
        message: 'Open ' + link.hostname + ' in your default browser?',
        detail: 'An extension workspace requested this link. Continue only if you expected to sign in or visit this site.',
        buttons: ['Cancel','Open browser'], defaultId: 0, cancelId: 0
      }).then(async answer => {
        if (answer.response === 1 && canOpenLink()) await shell.openExternal(link.href)
      }).catch(() => {
        if (canOpenLink()) void dialog.showMessageBox(owner, {
          type:'warning',message:'Could not open the browser. Check the default browser on this PC and try again.'
        }).catch(()=>{})
      }).finally(() => { reviewingLink = false })
    }
    return {action:'deny'}
  })
  wc.session.setPermissionCheckHandler(()=>false)
  wc.session.on('will-download',event=>event.preventDefault())
  wc.session.setPermissionRequestHandler((_wc, _perm, callback) => callback(false))
  let origin = ''
  if (persist && account) {
    const storage = extensionSecrets(join(app.getPath('userData'),'extension-accounts'),account,safeStorage)
    wc.ipc.handle('sxclaw:local-extension-storage',async (event,op:unknown,key:unknown,value:unknown)=>{
      const valid = () => {
        if (!origin || closed || wc.isDestroyed() || !current() || event.sender !== wc ||
            event.senderFrame !== wc.mainFrame) return false
        const url = new URL(wc.mainFrame.url)
        return url.origin === origin && url.pathname === '/'
      }
      try { return await storage(op,key,value,valid) }
      catch { throw Error('Could not access protected extension storage for this account.') }
    })
  }
  wc.on('will-redirect',(event,url)=>{if(new URL(url).origin!==origin)event.preventDefault()})
  let confirming = false
  async function requestPanelClose() {
    if (confirming || !panel || closed) return
    confirming = true
    try {
      const dirty = await wc.executeJavaScript("Boolean(document.querySelector('.tabs-container .tab.dirty, .editor-group-container .title.dirty'))").catch(() => true)
      if (closed || owner.isDestroyed()) return
      if (dirty) {
        const answer = await dialog.showMessageBox(owner, {
          type: 'warning', title: 'Extension editor',
          message: 'Close the extension with unsaved changes?',
          detail: 'Return to the editor and press Ctrl+S to save before closing.',
          buttons: ['Keep editing', 'Discard and close'], defaultId: 0, cancelId: 0
        })
        if (answer.response !== 1) return
      }
      close()
    } finally { confirming = false }
  }
  wc.on('will-navigate', (event, url) => {
    const target = new URL(url)
    if (target.origin !== origin) return event.preventDefault()
    if (target.pathname === '/sxclaw-close-extension-panel') {
      event.preventDefault()
      if (panel) void requestPanelClose()
    }
  })
  let closed = false
  let attached = false
  let promptStyle: string | undefined
  let panel = false
  let checking = false
  // Resolve the native view rectangle from the trusted app UI, never from
  // extension HTML. A hidden chat tab retains its isolated session.
  let measuring = false
  const syncDock = async () => {
    if (!dockId || measuring || closed || owner.isDestroyed()) return
    measuring = true
    try {
      const bounds = await owner.webContents.executeJavaScript(`(() => {
        const slot = document.querySelector('.code-ai-sidebar .sx-panel-host[data-session="${dockId}"]')
        if (!slot) return null
        const {x,y,width,height} = slot.getBoundingClientRect()
        if (width < 120 || height < 80 || document.querySelector('dialog[open],[aria-modal=true]:not([hidden])')) return false
        const visible = [[8,8],[width-8,8],[width/2,height/2],[8,height-8],[width-8,height-8]]
          .every(([dx,dy]) => slot.contains(document.elementFromPoint(x+dx,y+dy)))
        return visible && {x,y,width,height}
      })()`)
      if (closed || !current() || owner.isDestroyed()) return close()
      if (bounds === null) return close()
      if (!bounds) return client.setVisible(false)
      const z = owner.webContents.getZoomFactor()
      const x = Math.ceil(bounds.x*z), y = Math.ceil(bounds.y*z)
      const width = Math.floor((bounds.x+bounds.width)*z)-x
      const height = Math.floor((bounds.y+bounds.height)*z)-y
      const [w,h] = owner.getContentSize()
      if (x < 0 || y < 0 || x+width > w! || y+height > h!) return client.setVisible(false)
      const oldBounds = client.getBounds()
      if (x !== oldBounds.x || y !== oldBounds.y || width !== oldBounds.width || height !== oldBounds.height) {
        client.setBounds({x,y,width,height})
      }
      client.setVisible(true)
    } catch {
      if (!closed) close()
    } finally { measuring = false }
  }
  const fitPanel = () => {
    if (!panel || owner.isDestroyed() || closed) return
    const [width, height] = owner.getContentSize()
    if (dockId) { void syncDock(); return }
    if (workspaceMode) {
      client.setBounds({x:0,y:64,width:Math.max(1,width!),height:Math.max(1,height!-64)})
      return
    }
    const w = Math.max(1, Math.min(1100, width! - 80))
    const h = Math.max(1, Math.min(850, height! - 120))
    client.setBounds({ x: Math.floor((width! - w) / 2), y: 76, width: w, height: h })
  }
  const workspace = async () => {
    for (let i=0;i<240;i++) {
      if (closed || !current() || wc.isDestroyed()) throw Error('Extension workspace closed.')
      if (await wc.executeJavaScript("!!document.querySelector('.monaco-workbench')").catch(()=>false)) {
        panel=true
        fitPanel()
        owner.contentView.addChildView(client)
        attached=true
        wc.focus()
        return
      }
      await delay(125)
    }
    throw Error('The extension workspace did not load. Check your server version and SSH connection.')
  }
  const showPanel = async (tree: string, actions: string[] = []) => {
    if (closed || !current() || wc.isDestroyed() || owner.isDestroyed()) throw new Error('The extension session ended.')
    panel = true
    if (dockId) {
      client.setVisible(false)
      await syncDock()
    } else fitPanel()
    // Preserve the webview's own origin, CSP and messaging channel. Do not
    // transplant its document or expose arbitrary workbench UI.
    await wc.insertCSS(`
      body * { visibility:hidden !important }
      ${!tree ? `
        /* The workbench anchors two nested overlay wrappers to its own sidebar.
           Fit both to this native surface so Chromium paints and hit-tests the iframe. */
        body .sx-panel-parent { visibility:visible !important; clip:auto !important }
        body .sx-panel-parent:not(.monaco-workbench) {
          position:fixed !important; inset:0 !important; width:100vw !important; height:100vh !important;
          margin:0 !important; pointer-events:auto !important; z-index:10 !important;
        }
      ` : ''}
      ${dockId ? `
        body .quick-input-widget, body .quick-input-widget *,
        body .monaco-dialog-box, body .monaco-dialog-box *,
        body .notifications-toasts, body .notifications-toasts * { visibility:visible !important }
        body .quick-input-widget, body .notifications-toasts, body .monaco-dialog-box {
          max-width:100vw !important; z-index:2147483647 !important }
        /* Keep publisher notices readable without covering setup buttons. */
        body .notifications-toasts.visible {
          position:fixed !important; inset:auto 0 0 auto !important; max-height:36vh !important;
          box-sizing:border-box; overflow-y:auto !important; overflow-x:hidden !important;
        }
        body iframe.webview.sx-extension-frame { inset:0 !important; height:calc(100vh - var(--sx-notices,0px)) !important; z-index:1 !important }
        body #sx-panel-bar { display:none !important }
        body.sx-tools-open iframe.webview.sx-extension-frame { top:38px !important; height:calc(100vh - 38px - var(--sx-notices,0px)) !important }
        body.sx-tools-open #sx-panel-bar {
          display:flex !important; justify-content:flex-start; height:37px; padding:0 7px;
          background:var(--vscode-sideBar-background,#28282b); border-color:var(--vscode-panel-border,#494950);
          gap:3px; overflow-x:auto; scrollbar-width:thin;
        }
        body.sx-tools-open #sx-panel-bar button {
          flex:none; cursor:pointer; border:0; border-radius:6px; background:transparent;
          min-width:30px; height:30px; padding:0 7px; font:500 13px system-ui;
          color:var(--vscode-foreground,#fafafa); transition:background .15s ease
        }
        body.sx-tools-open #sx-panel-bar button.codicon { font:normal 16px codicon }
        body.sx-tools-open #sx-panel-bar button:is(:hover,:focus-visible) {
          background:var(--vscode-toolbar-hoverBackground,#52525a); outline:1px solid var(--vscode-focusBorder,#c5bbf8)
        }
      ` : ''}
      body .sx-panel-parent { overflow:visible !important; contain:none !important; transform:none !important; clip-path:none !important }
      body iframe.sx-extension-frame { visibility:visible !important; position:fixed !important; inset:46px 0 0 0 !important;
        width:100vw !important; height:calc(100vh - 46px) !important; z-index:2147483645 !important; pointer-events:auto !important }
      body .sx-extension-tree, body .sx-extension-tree * { visibility:visible !important }
      body .sx-extension-tree {position:fixed !important; inset:46px 0 0 0 !important;
        width:100vw !important; height:calc(100vh - 46px) !important; z-index:2147483645 !important; overflow:auto !important }
      body .sx-extension-tree .monaco-list {width:100% !important}
      #sx-panel-bar, #sx-panel-bar button { visibility:visible !important; color:#f3f3f4; font:500 14px system-ui }
      #sx-panel-bar { position:fixed; inset:0 0 auto; z-index:2147483647; background:#27272b; display:flex; padding:0 14px; height:46px;
        align-items:center; justify-content:space-between; border-bottom:1px solid #56565e }
      #sx-panel-bar button { border:1px solid #606069; border-radius:6px; background:#38383e; padding:5px 14px; cursor:pointer }
      #sx-panel-bar button:is(:hover,:focus-visible) { background:#50505b; outline:1px solid #bbb1ed }
    `)
    const deadline = Date.now() + 9000
    while (!closed && current() && Date.now() < deadline) {
      const ready = await wc.executeJavaScript(`(() => {
        const frames = [...document.querySelectorAll('iframe.webview')]
        // Focus was set by the selected view's own focus command. Never
        // fall through to the file explorer or an unrelated workbench pane.
        const tree = ${JSON.stringify(tree)}
        const trees = [...document.querySelectorAll('.pane.expanded .tree-explorer-viewlet-tree-view')].filter(item => {
          const pane = item.closest('.pane')
          const title = pane?.querySelector('.pane-header .title')?.textContent?.trim()
          const label = pane?.querySelector('.pane-header')?.getAttribute('aria-label')
          return title === tree || label === tree + ' Section'
        })
        const visible = frames.filter(f => f.getBoundingClientRect().width > 0 &&
          !f.closest('[style*="visibility: hidden"]'))
        // A second extension can restore its previous view on startup. Never
        // present that webview under a different publisher's panel title.
        const focused = visible.find(f => f === document.activeElement)
        const frame = tree ? (trees.length === 1 ? trees[0] : null)
          : focused || (visible.length === 1 ? visible[0] : null)
        if (!frame) return false
        if (tree && !frame.querySelector('.customview-tree')) return false
        frame.classList.add(tree ? 'sx-extension-tree' : 'sx-extension-frame')
        for (let p = frame.parentElement; p && p !== document.body; p=p.parentElement) p.classList.add('sx-panel-parent')
        const bar = document.createElement('div')
        bar.id = 'sx-panel-bar'
        if (${Boolean(dockId)}) {
          // Use the host's actual toolbar actions. This keeps context-sensitive
          // commands inside the host, without forwarding arbitrary command IDs.
          const labels = ${JSON.stringify(actions)}
          let notices
          const measure = () => {
            const height = notices?.classList.contains('visible') ? Math.ceil(notices.getBoundingClientRect().height) : 0
            document.body.style.setProperty('--sx-notices',height + 'px')
          }
          const resize = new ResizeObserver(measure)
          const observeNotices = () => {
            const next = document.querySelector('.notifications-toasts')
            if (notices === next) return
            resize.disconnect()
            notices = next
            if (notices) resize.observe(notices)
            measure()
          }
          observeNotices()
          const find = title => [...document.querySelectorAll(
            '.part.sidebar .pane-header .action-label, .part.auxiliarybar .pane-header .action-label,' +
            '.part.sidebar .title-actions .action-label, .part.auxiliarybar .title-actions .action-label'
          )].find(el => el.getAttribute('aria-label') === title &&
            !el.closest('.disabled,[aria-disabled=true],[aria-hidden=true].part'))
          // Some publishers open account/settings in a separate editor webview.
          // Only follow newly created panels from the same extension. Keep the
          // original view mounted so returning preserves its draft and scroll.
          const ownerOf = el => {
            try {
              const u = new URL(el.src)
              return u.searchParams.get('extensionId')?.toLowerCase()
            } catch { return null }
          }
          const owner = ownerOf(frame)
          const known = new WeakSet(frames)
          const editors = new Map()
          let pendingAction
          let currentFrame = frame
          const show = next => {
            if (next === currentFrame) return
            currentFrame.classList.remove('sx-extension-frame')
            for (let p = currentFrame.parentElement; p && p !== document.body; p=p.parentElement) p.classList.remove('sx-panel-parent')
            currentFrame = next
            next.classList.add('sx-extension-frame')
            for (let p = next.parentElement; p && p !== document.body; p=p.parentElement) p.classList.add('sx-panel-parent')
            sync()
          }
          const sync = () => {
            if (!bar.isConnected) return
            const nested = currentFrame !== frame
            const active = nested ? [] : labels.filter(title => find(title))
            const signature = JSON.stringify([nested,active])
            if (bar.dataset.actions === signature) return
            bar.dataset.actions = signature
            bar.replaceChildren()
            if (nested) {
              const back = document.createElement('button')
              back.type = 'button'
              back.textContent = '← Back to extension'
              back.onclick = () => {
                pendingAction = undefined
                show(frame)
                frame.focus()
              }
              bar.append(back)
            }
            for (const title of active) {
              const source = find(title)
              const button = document.createElement('button')
              button.type = 'button'
              button.setAttribute('aria-label',title)
              button.title = title
              const icon = [...source.classList].find(c => /^codicon-[a-z0-9-]+$/.test(c))
              if (icon) button.classList.add('codicon',icon)
              else button.textContent = title
              button.onclick = () => {
                const command = find(title)
                if (!command) return
                pendingAction = {title, at:performance.now()}
                command.click()
                // A publisher may reuse an already open settings editor.
                const editor = editors.get(title)
                if (editor?.isConnected && ownerOf(editor) === owner) show(editor)
              }
              bar.append(button)
            }
            document.body.classList.toggle('sx-tools-open',nested || active.length > 0)
          }
          bar.setAttribute('role','toolbar')
          bar.setAttribute('aria-label','Extension actions')
          document.body.append(bar)
          sync()
          if (owner) {
            const follow = candidate => {
              if (!candidate.matches('iframe.webview.ready') || known.has(candidate) || ownerOf(candidate) !== owner) return
              known.add(candidate)
              if (pendingAction && performance.now() - pendingAction.at < 10000) {
                editors.set(pendingAction.title, candidate)
                pendingAction = undefined
              }
              show(candidate)
            }
            const panels = new MutationObserver(changes => {
              if (!notices?.isConnected) observeNotices()
              if (!currentFrame.isConnected && frame.isConnected) show(frame)
              for (const change of changes) {
                if (change.target === notices) measure()
                if (change.type === 'attributes' && change.target instanceof HTMLIFrameElement) follow(change.target)
                for (const node of change.addedNodes) {
                  if (!(node instanceof Element)) continue
                  follow(node)
                  node.querySelectorAll('iframe.webview').forEach(follow)
                }
              }
            })
            document.addEventListener('focusin',event => {
              if (event.target instanceof HTMLIFrameElement) follow(event.target)
            })
            panels.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['src','class']})
          }
          if (labels.length) {
            const observer = new MutationObserver(sync)
            for (const part of document.querySelectorAll('.part.sidebar,.part.auxiliarybar')) {
              observer.observe(part,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-disabled','aria-label','class']})
            }
          }
          return true
        }
        bar.textContent = tree ? 'SXCLAW   /   Extension tree' : 'SXCLAW   /   Extension panel'
        const done = document.createElement('button')
        done.textContent = 'Close panel'
        done.onclick = () => {
          window.location.assign('/sxclaw-close-extension-panel')
        }
        bar.append(done)
        document.body.append(bar)
        return true
      })()`)
      if (ready && !closed && current() && !owner.isDestroyed()) {
        fitPanel()
        if (!attached) owner.contentView.addChildView(client)
        attached = true
        if (!dockId) wc.focus()
        return
      }
      await delay(120)
    }
    close()
    throw new Error(tree ? 'The extension did not focus its tree. Check the active file and view requirements.' : 'The extension opened a tab but did not provide a displayable webview.')
  }
  owner.on('resize', fitPanel)
  wc.on('before-input-event', (event,input) => {
    if (panel && input.type === 'keyDown' && input.key === 'Escape' && input.shift) { event.preventDefault(); void requestPanelClose() }
  })
  const hidePrompt = () => {
    if (!attached) return
    attached = false
    if (!owner.isDestroyed()) {
      owner.contentView.removeChildView(client)
      owner.webContents.focus()
    }
  }
  const syncPrompt = async () => {
    if (closed || !current() || owner.isDestroyed() || wc.isDestroyed() || !origin || new URL(wc.getURL()).origin !== origin) return
    const [width, height] = owner.getContentSize()
    const w = Math.max(1, Math.min(640, width! - 32))
    const h = Math.max(1, Math.min(420, height! - 110))
    const x = Math.round((width! - w) / 2)
    const y = 76
    if (!attached) client.setBounds({ x, y, width: w, height: h })
    if (!promptStyle) {
      promptStyle = await wc.insertCSS(`
        body, .monaco-workbench { background: #212123 !important }
        body * { visibility: hidden !important }
        .quick-input-widget, .quick-input-widget * { visibility: visible !important }
        .quick-input-widget { top: 0 !important; left: 0 !important; width: 100% !important; margin: 0 !important;
          max-height: 100vh !important; overflow: auto !important; box-sizing: border-box; }
        .quick-input-widget::before { content: "SXCLAW   /   Extension input"; display:block; padding:10px;
          font: 600 13px system-ui; color: #dedee5; background: #28282b; }
      `)
    }
    const size = await wc.executeJavaScript(`(() => {
      const prompt = document.querySelector('.quick-input-widget')
      if (!prompt || !prompt.contains(document.activeElement)) return 0
      return Math.ceil(prompt.scrollHeight)
    })()`)
    if (!size || !Number.isFinite(size) || closed || !current() || owner.isDestroyed()) return hidePrompt()
    client.setBounds({ x, y, width: w, height: Math.min(h, Math.max(86, size + 2)) })
    if (!attached) {
      owner.contentView.addChildView(client)
      attached = true
      wc.focus()
    }
  }
  let child: ReturnType<typeof spawn> | undefined
  let sshStop:(()=>void)|undefined
  let directory: string | undefined
  const close = () => {
    if (closed) return
    closed = true
    hidePrompt()
    clearInterval(timer)
    owner.removeListener('resize', fitPanel)
    owner.removeListener('closed', close)
    owner.webContents.removeListener('render-process-gone', close)
    if (!client.webContents.isDestroyed()) client.webContents.close()
    sshStop?.()
    if (child?.pid && child.exitCode === null && child.signalCode === null) void terminateProcessTree(child.pid).catch(() => undefined)
    if (directory) void rm(directory, {recursive: true, force: true, maxRetries: 6}).catch(() => undefined)
    if (engines.get(key)?.close === close) engines.delete(key)
    if (dockId && !owner.isDestroyed() && !owner.webContents.isDestroyed()) {
      void owner.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('sxclaw:dock-ended',{detail:'${dockId}'}))`).catch(()=>{})
    }
  }
  const timer = setInterval(() => {
    if (!current() || owner.isDestroyed() || wc.isDestroyed()) return close()
    if (dockId && panel && attached) void syncDock()
    if (!panel || !attached || checking) return
    if(workspaceMode){
      checking=true
      void wc.executeJavaScript(`(() => {
        const banner=document.getElementById('workbench.parts.banner')
        const manage=[...(banner?.querySelectorAll('a,[role=button]')||[])].find(link=>link.innerText.trim()==='Manage')
        const restricted=document.getElementById('status.workspaceTrust')
        const review=document.getElementById('sx-review-trust')
        if(!manage && !restricted?.offsetWidth)review?.remove()
        else if(!review && (manage || restricted?.offsetWidth)){
          const button=document.createElement('button')
          button.id='sx-review-trust'
          button.innerText='Review folder trust'
          button.title='Restricted mode can prevent extensions and debugging. Review the folder before enabling code execution.'
          button.style.cssText='position:fixed;z-index:2147483647;right:313px;top:1px;color:#ffe5b5;background:#413220;border:1px solid #9c7640;padding:4px 10px;border-radius:6px;font:500 13px/18px system-ui;cursor:pointer'
          button.onclick=()=> {
            const entry=document.getElementById('status.workspaceTrust')
            if(manage?.isConnected)manage.click()
            else (entry?.querySelector('a')||entry)?.click()
          }
          if(window.innerWidth>=1160)document.body.appendChild(button)
        }
        if(window.innerWidth<1160)review?.remove()
        const previous=document.getElementById('sx-return')
        if(previous){
          if(previous.dataset.dismiss==='true'){
            delete previous.dataset.dismiss
            return 'review-close'
          }
          return
        }
        const back=document.createElement('button')
        back.id='sx-return'
        back.textContent='${ssh?ssh.remote.kind?.toUpperCase() ?? 'SSH':'Extensions'}  ·  Return to SXCLAW'
        back.title='Close this workspace (Shift + Escape)'
        back.type='button'
        back.onclick=event=>{
          event.preventDefault()
          event.stopPropagation()
          back.dataset.dismiss='true'
        }
        back.style.cssText='position:fixed;z-index:2147483647;right:130px;top:1px;color:#f4f4f5;background:#303137;border:1px solid #686871;padding:4px 12px;border-radius:6px;font:500 13px/18px system-ui;text-decoration:none;cursor:pointer;'
        document.body.appendChild(back)
      })()`).then(action=> {
        if(action==='review-close')return requestPanelClose()
      }).catch(()=>{}).finally(()=>{checking=false})
      return
    }
    checking = true
    void wc.executeJavaScript("!!document.querySelector('#sx-panel-bar') && !!document.querySelector('iframe.sx-extension-frame, .sx-extension-tree')")
      .then(visible => { if (!visible) close() }, close).finally(() => { checking = false })
  }, dockId ? 160 : 320)
  owner.once('closed', close)
  owner.webContents.once('render-process-gone', close)
  const ready = (async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sxclaw-extension-session-'))
    directory = dir
    if (closed) {await rm(dir, {recursive: true, force: true}); throw new Error('The project closed.')}
    const token = randomBytes(32).toString('hex')
    // Serve the pinned webview bootstrap from the matching engine distribution.
    // Preserve the per-view origin hash, sandbox, CSP and worker scope. Never
    // redirect extension scripts or remote assets to local filesystem paths.
    const product = JSON.parse(await readFile(join(runtime(),'product.json'),'utf8'))
    const template = product.webviewContentExternalBaseUrlTemplate
    if (typeof template === 'string' && template.startsWith('https://{{uuid}}.vscode-cdn.net/')) {
      const directoryPath = new URL(template.replace('{{uuid}}','placeholder')).pathname
      const session = wc.session
      session.protocol.handle('https', async request => {
        const url = new URL(request.url)
        if (request.method === 'GET' && /^[a-z0-9]{32,64}\.vscode-cdn\.net$/u.test(url.host) && url.pathname.startsWith(directoryPath)) {
          const file = url.pathname.slice(directoryPath.length)
          if (file === 'index.html' || file === 'fake.html' || file === 'service-worker.js') {
            const body = await readFile(join(runtime(),'out/vs/workbench/contrib/webview/browser/pre',file),'utf8')
            return new Response(body,{headers:{'Content-Type':file.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8','Cache-Control':'no-store'}})
          }
        }
        return session.fetch(request,{bypassCustomProtocolHandlers:true})
      })
      wc.once('destroyed', () => session.protocol.unhandle('https'))
    }
    if(ssh) {
      const connection=startSshHost(ssh.remote,ssh.knownHosts,ssh.path,()=>!closed && current(),ssh.vsix)
      delete ssh.vsix
      const host=await connection
      sshStop=host.stop
      if (closed || !current() || host.child.exitCode!==null) {host.stop();throw Error('The remote session ended.')}
      host.child.once('close',close)
      origin=new URL(host.url).origin
      try {await wc.loadURL(host.url)} catch {throw Error('Cannot load the remote server. Verify remote forwarding and the server web client.')}
      return dir
    }
    // The verified SXCLAW window owns the trust decision for this single root.
    child = spawn(join(runtime(), 'node.exe'), [join(runtime(), 'out/server-main.js'), '--host', '127.0.0.1', '--port', '0',
      '--connection-token', token, ...(workspaceMode?[]:['--disable-workspace-trust']), '--telemetry-level', 'off', '--server-data-dir', dataDir()],
      {env: {...sanitiseEnv(environment), SXCLAW_EXTENSION_BRIDGE: dir}, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']})
    child.once('error', close)
    child.once('exit', close)
    child.stderr?.resume()
    let tail = ''
    child.stdout?.on('data', chunk => {
      if (closed || origin) return
      tail = (tail + String(chunk)).slice(-4096)
      const port = /Extension host agent listening on (\d+)\r?\n/.exec(tail)?.[1]
      if (!port) return
      origin = 'http://127.0.0.1:' + port
      const url = new URL(origin)
      url.searchParams.set('tkn', token)
      url.searchParams.set('folder', decodeURIComponent(pathToFileURL(folder).pathname))
      void wc.loadURL(url.href).catch(close)
    })
    const deadline = Date.now() + 90_000
    while (!closed && current() && Date.now() < deadline) {
      if (workspaceMode && origin && wc.getURL().startsWith(origin+'/')) return dir
      if (await stat(join(dir, 'ready')).then(() => true, () => false)) return dir
      await delay(150)
    }
    throw new Error('The workspace extension engine did not start. Reopen Extension tools to retry.')
  })().catch(e => {close(); throw e})
  const result = {folder, current, ready, close, dockId, requestPanelClose, workspace, syncPrompt, hidePrompt, showPanel, panelVisible: () => panel, busy: false}
  engines.set(key, result)
  return result
}

export async function openExtensionWorkspace(owner:BrowserWindow,folder:string,current:()=>boolean,env:NodeJS.ProcessEnv,ssh?:RemoteHost,account?:string) {
  if(changingPackages) throw Error('Wait for the extension installation to finish.')
  const engine=engineFor(owner,folder,current,env,true,ssh,undefined,account)
  engine.busy=true
  try {
    await engine.ready
    await engine.workspace()
  } catch(error) {
    engine.close()
    throw error
  } finally {engine.busy=false}
}

export async function extensionTool(owner: BrowserWindow, folder: string, current: () => boolean, env: NodeJS.ProcessEnv,
  request: Parameters<import('@openassist/shared-contracts').DesktopApi['extensions']['tool']>[0], host: ExtensionHostManager, actions?: string[], account?:string): Promise<Row[]> {
  const ownerId = owner.id
  if (changingPackages) throw new Error('Wait for the extension installation or removal to finish.')
  const engine = engineFor(owner, folder, current, env, false, undefined, request.dockId, account)
  if (engine.panelVisible()) throw new Error('Close the extension panel before starting another action.')
  if (engine.busy) throw new Error('Wait for the current extension action to finish.')
  engine.busy = true
  try {
    const dir = await engine.ready
    const editorFile = request.action === 'invoke' || request.action === 'format' ? request.editorFile : undefined
    const snapshot = editorFile ? await host.runtimeEditor(folder, editorFile) : undefined
    if (snapshot?.isDirty) throw new Error('Save the file before running the extension command.')
    if (!current()) throw new Error('The workspace changed.')
    const file = join(dir, randomUUID() + '.request')
    await writeFile(file + '.tmp', JSON.stringify({ ...request, expectedText: snapshot?.text, selections: snapshot?.selections }))
    await rename(file + '.tmp', file)
    const end = Date.now() + 90_000
    while (engines.get(ownerId) === engine && current() && Date.now() < end) {
      const content = await readFile(file + '.result', 'utf8').catch(() => '')
      if (content) {
        await rm(file + '.result', {force: true})
        const reply = JSON.parse(content)
        if (!reply.ok) {
          if (request.action === 'invoke' || request.action === 'format') engine.close()
          throw new Error(String(reply.error))
        }
        if (request.dockId && (!reply.panel || reply.tree || reply.editedText !== undefined)) {
          engine.close()
          throw Error('This extension did not open its webview. Try the extension workspace.')
        }
        if (editorFile && snapshot && reply.editedText !== undefined) {
          // Discard the hidden editor copy. The visible Monaco buffer owns undo and save.
          engine.close()
          if (!current() || typeof reply.editedText !== 'string' || reply.editedText.length > 1_048_576) {
            throw new Error('The project changed or the extension edit exceeded the editor limit.')
          }
          const lines = snapshot.text.split(/\r\n|\r|\n/u)
          await host.runtimeEditor(folder, editorFile, {
            expectedVersion: snapshot.version, expectedText: snapshot.text,
            edits: [{ start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines.at(-1)!.length }, text: reply.editedText }]
          })
        }
        if (reply.panel && request.action === 'invoke' && reply.editedText === undefined) {
          engine.hidePrompt()
          try { await engine.showPanel(typeof reply.tree === 'string' ? reply.tree : '', actions) } catch (error) { engine.close(); throw error }
        }
        return reply.rows
      }
      if (request.action === 'invoke' && !request.dockId) await engine.syncPrompt().catch(() => engine.hidePrompt())
      await delay(150)
    }
    engine.close()
    throw new Error(request.action === 'invoke'
      ? 'The extension command did not return. Commands that need their own dialog or interactive editor require a compatible UI.'
      : 'The extension action ended without a response.')
  } catch (error) {
    if (request.dockId) engine.close()
    throw error
  } finally {if (!engine.panelVisible()) engine.hidePrompt(); engine.busy = false}
}
