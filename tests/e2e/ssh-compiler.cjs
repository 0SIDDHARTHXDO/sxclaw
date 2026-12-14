// Run from the repo root with ssh2 on NODE_PATH and SXCLAW_TS_SERVER set to lib/cli.mjs.
// A fresh loopback host accepts one test identity and a single fixed language
// server command. The compiler talks directly to SXCLAW over Windows OpenSSH.
const { Server, utils } = require('ssh2')
const { spawn, execFileSync } = require('node:child_process')
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, dirname } = require('node:path')
const { once } = require('node:events')

async function main() {
  const cli = process.env.SXCLAW_TS_SERVER
  if (!cli || !require('node:fs').existsSync(cli)) throw Error('Set SXCLAW_TS_SERVER to the installed TypeScript language server CLI.')
  const host = utils.generateKeyPairSync('ed25519')
  const identity = utils.generateKeyPairSync('ed25519')
  const key = utils.parseKey(identity.public)
  const connections = new Set()
  let compiler
  const server = new Server({hostKeys:[host.private]}, conn => {
    connections.add(conn)
    conn.once('close', () => connections.delete(conn))
    conn.on('error', () => conn.end())
    conn.on('authentication', ctx => {
      if (ctx.method !== 'publickey' || ctx.username !== 'tester' ||
          !key.getPublicSSH().equals(ctx.key.data) ||
          (ctx.signature && key.verify(ctx.blob,ctx.signature) !== true)) return ctx.reject(['publickey'])
      ctx.accept()
    })
    conn.on('ready', () => conn.on('session', grant => {
      grant().on('exec',(accept,reject,info) => {
        if (compiler || info.command !== 'exec typescript-language-server --stdio') return reject()
        const channel = accept()
        compiler = spawn(process.execPath,[cli,'--stdio'],{cwd:dirname(cli),windowsHide:true})
        compiler.stderr.pipe(process.stderr)
        channel.pipe(compiler.stdin)
        compiler.stdout.pipe(channel,{end:false})
        compiler.stdin.on('error', () => channel.end())
        channel.on('close', () => compiler.kill())
        compiler.once('exit',code => {
          if (!channel.destroyed) { channel.exit(code ?? 1); channel.end() }
        })
      })
    }))
  })
  const root = mkdtempSync(join(tmpdir(),'sx SSH compiler '))
  try {
    if (process.platform === 'win32') {
      const options = {windowsHide:true, encoding:'utf8'}
      const account = execFileSync('whoami.exe',[],options).trim()
      execFileSync('icacls.exe',[root,'/inheritance:r','/grant:r',account+':(OI)(CI)F'],options)
    }
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const port = server.address().port
    writeFileSync(join(root,'identity'),identity.private,{mode:0o600})
    writeFileSync(join(root,'known_hosts'),'[127.0.0.1]:'+port+' '+host.public+'\n')
    const run = spawn(process.execPath,['node_modules/vitest/vitest.mjs','run','--maxWorkers','1','ssh-language.test.ts'],{
      env:{...process.env,SXCLAW_TS_PORT:String(port),SXCLAW_TS_ROOT:root},windowsHide:true,stdio:'inherit'
    })
    const [code] = await once(run,'exit')
    if (code !== 0 || !compiler) throw Error('Compiler over OpenSSH failed or did not start.')
    console.log('PASS | TypeScript over key-authenticated OpenSSH')
  } finally {
    for (const conn of connections) conn.end()
    compiler?.kill()
    server.close()
    rmSync(root,{recursive:true,force:true})
  }
}
main().catch(err => { console.error(err); process.exitCode=1 })
