// Empirical probe: does adb behave differently under a large composed env?
const { spawn } = require('node:child_process')
const ADB = 'C:\\Users\\SIDHU\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe'

function run(label, env) {
  return new Promise((resolve) => {
    const child = spawn(ADB, ['devices'], { env, windowsHide: true })
    let out = ''
    let err = ''
    child.stdout.on('data', (c) => { out += c })
    child.stderr.on('data', (c) => { err += c })
    child.on('error', (e) => resolve(`${label}: SPAWN-ERROR ${e.message}`))
    child.on('close', (code) => resolve(`${label}: exit=${code} out=${JSON.stringify(out.slice(0, 80))} err=${JSON.stringify(err.slice(0, 80))}`))
    setTimeout(() => { try { child.kill() } catch {} }, 15000)
  })
}

const hugePath = Array.from({ length: 200 }, (_, i) => `C:\\Program Files (x86)\\some\\dir\\number\\${i}`).join(';')

;(async () => {
  console.log(await run('normal   ', process.env))
  console.log(await run('hugePATH ', { ...process.env, PATH: hugePath }))
  console.log(await run('noSystemRoot', { ...process.env, SystemRoot: undefined, SYSTEMROOT: undefined }))
  console.log(await run('termOnly ', { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }))
})()
