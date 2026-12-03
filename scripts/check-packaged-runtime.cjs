const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { createReadStream } = require('node:fs')
const { join } = require('node:path')

async function executableHash(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

module.exports = async ({ appOutDir, electronPlatformName }) => {
  if (electronPlatformName !== 'win32' || process.platform !== 'win32') return
  const file = join(appOutDir, 'SXCLAW.exe')
  const before = await executableHash(file)
  const result = spawnSync(file, ['-e', 'console.log("SXCLAW_RUNTIME_OK")'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 15_000, windowsHide: true
  })
  if (result.status !== 0 || !result.stdout?.includes('SXCLAW_RUNTIME_OK')) {
    throw new Error(`Packaged runtime failed before installer creation: ${result.error?.message ?? result.status}. ${result.stderr ?? ''}`)
  }
  if (await executableHash(file) !== before) throw new Error('Packaged executable changed during its runtime check.')
}
