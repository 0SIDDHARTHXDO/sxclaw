import { contextBridge, ipcRenderer } from 'electron'

// This preload is exclusive to the bundled local workbench. Publisher webviews
// keep their original sandbox. They can only use the host's normal extension API.
if (process.isMainFrame && location.protocol === 'http:' && location.hostname === '127.0.0.1' && location.pathname === '/') {
  const invoke = (operation: string, key?: string, value?: string) =>
    ipcRenderer.invoke('sxclaw:local-extension-storage',operation,key,value)
  contextBridge.exposeInMainWorld('sxclawExtensionStorage',{
    type:'persisted',
    get:(key:string)=>invoke('get',key),
    set:(key:string,value:string)=>invoke('set',key,value),
    delete:(key:string)=>invoke('delete',key),
    keys:()=>invoke('keys')
  })
}
