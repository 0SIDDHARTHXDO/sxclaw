import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { unzipSync } from 'fflate'
const root = new URL('../.local/rc81-real-extensions/', import.meta.url)
await mkdir(root, {recursive:true})
const ids = ['dracula-theme/theme-dracula','GitHub/github-vscode-theme','akamud/vscode-theme-onedark','sdras/night-owl','EricSia/pythonsnippets3','xabikos/JavaScriptSnippets','ms-python/python','formulahendry/code-runner']
const results = []
for (const id of ids) {
  try {
    const response = await fetch(`https://open-vsx.org/api/${id}`, {signal:AbortSignal.timeout(30000)})
    if (!response.ok) throw new Error(`Metadata HTTP ${response.status}`)
    let metadata = await response.json()
    if (metadata.targetPlatform && !['universal','win32-x64'].includes(metadata.targetPlatform)) {
      const targetResponse = await fetch(`https://open-vsx.org/api/${id}/win32-x64/${metadata.version}`, {signal:AbortSignal.timeout(30000)})
      if (!targetResponse.ok) throw new Error(`Windows metadata HTTP ${targetResponse.status}`)
      metadata = await targetResponse.json()
    }
    const download = await fetch(metadata.files.download, {signal:AbortSignal.timeout(90000)})
    if (!download.ok) throw new Error(`Archive HTTP ${download.status}`)
    const bytes = Buffer.from(await download.arrayBuffer())
    const entries = unzipSync(bytes, {filter:entry => entry.name === 'extension/package.json'})
    const manifest = JSON.parse(Buffer.from(entries['extension/package.json']).toString('utf8'))
    const filename = `${id.replace('/','.')}-${metadata.version}.vsix`
    await writeFile(new URL(filename, root), bytes)
    await writeFile(new URL(`${id.replace('/','.')}.metadata.json`,root),JSON.stringify(metadata,null,2))
    const record = {id: `${manifest.publisher}.${manifest.name}`, version:manifest.version, filename, url:metadata.files.download, sha256:createHash('sha256').update(bytes).digest('hex'), size:bytes.length, main:manifest.main??null, browser:manifest.browser??null, contributions:Object.keys(manifest.contributes??{}), icon:manifest.icon??null, dependencies:manifest.extensionDependencies??[]}
    results.push(record); console.log(JSON.stringify(record))
  } catch (error) { results.push({id,error:String(error)}); console.log(id,String(error)) }
}
await writeFile(new URL('inventory.json',root),JSON.stringify(results,null,2))
if (results.some(entry => 'error' in entry)) process.exitCode = 1

