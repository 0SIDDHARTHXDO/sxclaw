const vscode = require('vscode')
const {join,relative} = require('node:path')
const {performance} = require('node:perf_hooks')

module.exports = async function measure(base) {
  const docs = await Promise.all(Array.from({length:25},(_,i) =>
    vscode.workspace.openTextDocument(vscode.Uri.file(join(base,'clients','client'+i+'.ts')))))
  await vscode.window.showTextDocument(docs[0])
  // Extension tests can start before language activation on a cold profile.
  const service = vscode.extensions.getExtension('vscode.typescript-language-features')
  if (service && !service.isActive) await service.activate()
  const lookup = async (doc,line) => {
    const text=doc.lineAt(line).text
    const pos=new vscode.Position(line,text.indexOf('@bench/')+3)
    const result=await vscode.commands.executeCommand('vscode.executeDefinitionProvider',doc.uri,pos)
    return [...new Set((result??[]).map(link=>
      relative(base,(link.targetUri??link.uri).fsPath).replaceAll('\\','/')))]
  }
  // Use a separate import to allow the native TS service to initialize.
  let ready=false
  for(let n=0;n<60;n++) {
    if ((await lookup(docs[0],8)).includes('packages/warm/start.ts')) {ready=true;break}
    await new Promise(done=>setTimeout(done,500))
  }
  if (!ready) throw Error('Editor import service did not initialize. Language '+docs[0].languageId+', TS active '+service?.isActive+', workspace trusted '+vscode.workspace.isTrusted)
  const rows=[]
  for(const index of Array.from({length:200},(_,i)=>(i*73+17)%200)) {
    const doc=docs[Math.floor(index/8)]
    const start=performance.now()
    const targets=await lookup(doc,index%8)
    rows.push({index,targets,ms:performance.now()-start})
  }
  return {app:vscode.env.appName,version:vscode.version,rows}
}
