#!/usr/bin/env node
/**
 * SXCLAW catalog publisher (E4/E8) — one command turns this repo into a working
 * provisioning chain.
 *
 * WHAT IT DOES
 *   1. Ensures a key pair exists (Ed25519). The PRIVATE key never leaves this
 *      machine; the PUBLIC key goes into the app's catalog config.
 *   2. Builds a catalog document against the E4 contract. Two modes:
 *      - real:    `node` from nodejs.org — the release index is fetched, the
 *                 artifact's SHA-256 is read from the publisher's own
 *                 SHASUMS256.txt and PINNED in the catalog (`sha256-pinned`),
 *                 so the app verifies the download against the publisher's hash
 *                 without trusting the mirror.
 *      - fixture: `--fixture` builds a tiny local tar.gz (for offline tests /
 *                 demos) with a pinned hash of the file it just wrote.
 *   3. Signs the canonical JSON of the catalog (the app verifies with the same
 *      canonicalization) and writes the wire envelope.
 *
 * OUTPUTS (in --out, default ./outputs/catalog)
 *   sxclaw-private.pem      keep secret; never ship, never commit
 *   sxclaw-public.pem       the pinned key for the app config
 *   catalog.json            the SIGNED envelope to host at any HTTPS URL
 *   sxclaw-catalog-config.json  {url, publicKeyPem, keyId} to place in the app
 *   artifact(s)             fixture mode only: the archive the catalog points at
 *
 * USAGE
 *   node scripts/catalog-publish.mjs --url https://example.com/catalog.json
 *   node scripts/catalog-publish.mjs --fixture --url http://127.0.0.1:8123/catalog.json
 *   node scripts/catalog-publish.mjs --real node --platform win-x64 --url https://…
 *
 * The app side (see apps/desktop/src/main/catalog-config.ts) reads
 * `sxclaw-catalog-config.json` from the userData directory (or the repo root in
 * development) and refuses to use a config whose key does not verify the
 * hosted catalog — a config alone can never make an untrusted document active.
 */

import { createHash, generateKeyPairSync, sign as cryptoSign } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const parseArgs = (argv) => {
  const args = { out: 'outputs/catalog', fixture: false, real: null, platform: 'win-x64', catalogVersion: 1, fixtureNode: null, artifact: null, artifactUrl: null, tool: null, version: null, license: null, label: null }
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i]
    const next = () => argv[++i]
    if (flag === '--out') args.out = next()
    else if (flag === '--url') args.url = next()
    else if (flag === '--fixture') args.fixture = true
    else if (flag === '--real') args.real = next()
    else if (flag === '--platform') args.platform = next()
    else if (flag === '--platforms') args.platforms = next().split(',').map((item) => item.trim()).filter((item) => item.length > 0)
    else if (flag === '--fixture-node') args.fixtureNode = next()
    else if (flag === '--catalog-version') args.catalogVersion = Number.parseInt(next(), 10)
    else if (flag === '--artifact') args.artifact = next()
    else if (flag === '--artifact-url') args.artifactUrl = next()
    else if (flag === '--tool') args.tool = next()
    else if (flag === '--version') args.version = next()
    else if (flag === '--license') args.license = next()
    else if (flag === '--label') args.label = next()
    else if (flag === '--help' || flag === '-h') args.help = true
    else throw new Error(`Unknown argument: ${flag}`)
  }
  return args
}

const USAGE = `Usage:
  node scripts/catalog-publish.mjs --url <https URL to host catalog.json> [--out <dir>]
  node scripts/catalog-publish.mjs --fixture --url <URL> [--out <dir>] [--fixture-node <binary>]
  node scripts/catalog-publish.mjs --real node --platform win-x64 --url <URL>
  node scripts/catalog-publish.mjs --artifact <local file> --artifact-url <https URL of that file>
      --tool <git|node|python|jdk|go|rust|dotnet|c-compiler|php|ruby> --version <version>
      [--license <name>] [--label <label>] [--platforms win-x64,linux-x64] --url <URL>

  --artifact publishes an OWNER-PROVIDED SDK/compiler artifact. The local file is hashed
  and that hash is pinnaed in the catalog; the download URL is the one YOU provide (the
  publisher never invents URLs). Host the artifact yourself and keep licensing terms.
  Each run publishes ONE artifact entry; run again with a merged catalog for more.`

/** Deterministic JSON: sorted keys, no whitespace — the bytes that are signed. */
const canonicalJson = (value) => {
  if (value === null || typeof value === 'number') return JSON.stringify(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, member]) => member !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`).join(',')}}`
  }
  throw new TypeError(`canonicalJson cannot encode ${typeof value}`)
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex')

/** Minimal ustar writer for the fixture archive (regular files only). */
const tarEntry = (name, data, type = '0') => {
  const header = Buffer.alloc(512)
  header.write(name.slice(0, 100), 0, 'utf8')
  header.write('0000644\0', 100, 'utf8')
  header.write('0000000\0', 108, 'utf8')
  header.write('0000000\0', 116, 'utf8')
  header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 'utf8')
  header.write('00000000000\0', 136, 'utf8')
  header.write('        ', 148, 'utf8')
  // '5' = directory. Writing a directory as a regular file makes extraction fail
  // (it would open a file literally named "runtime/"), which the catalog E2E caught.
  header.write(type, 156, 'utf8')
  header.write('ustar\0', 257, 'utf8')
  header.write('00', 263, 'utf8')
  let sum = 0
  for (const byte of header) sum += byte
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'utf8')
  const padded = data.length % 512 === 0 ? data : Buffer.concat([data, Buffer.alloc(512 - (data.length % 512))])
  return Buffer.concat([header, padded])
}
const buildFixtureTarGz = (options = {}) => {
  // A REAL executable can be embedded (the E2E passes process.execPath) so the probe
  // that follows the install actually runs and reports a parsed version — the whole
  // chain including `ready` is proven, not just the file placement.
  const nodeEntry = options.binaryPath === null || options.binaryPath === undefined
    ? { name: 'bin/node', data: Buffer.from('#!/bin/sh\necho v0.0.0-fixture\n') }
    : {
        name: options.platform === 'win-x64' ? 'bin/node.exe' : 'bin/node',
        data: readFileSync(options.binaryPath)
      }
  const payload = Buffer.concat([
    tarEntry('runtime/', Buffer.alloc(0), '5'),
    tarEntry('bin/', Buffer.alloc(0), '5'),
    tarEntry(nodeEntry.name, nodeEntry.data),
    tarEntry('version', Buffer.from('0.0.0-fixture\n'))
  ])
  return gzipSync(Buffer.concat([payload, Buffer.alloc(1024)]))
}

const ensureKeys = (outDir) => {
  const privatePath = join(outDir, 'sxclaw-private.pem')
  const publicPath = join(outDir, 'sxclaw-public.pem')
  if (existsSync(privatePath) && existsSync(publicPath)) {
    return {
      privateKeyPem: readFileSync(privatePath, 'utf8'),
      publicKeyPem: readFileSync(publicPath, 'utf8'),
      created: false
    }
  }
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  writeFileSync(privatePath, privateKeyPem, { mode: 0o600 })
  writeFileSync(publicPath, publicKeyPem, { mode: 0o644 })
  return { privateKeyPem, publicKeyPem, created: true }
}

const realNodeEntry = async (platform) => {
  const indexResponse = await fetch('https://nodejs.org/dist/index.json', { signal: AbortSignal.timeout(30_000) })
  if (!indexResponse.ok) throw new Error(`nodejs.org release index answered ${indexResponse.status}`)
  const releases = await indexResponse.json()
  const lts = releases.find((release) => release.lts)
  if (lts === undefined) throw new Error('No LTS release found in the index')
  const version = lts.version.replace(/^v/, '')
  const archiveName = platform === 'win-x64'
    ? `node-v${version}-win-x64.zip`
    : platform === 'linux-x64'
      ? `node-v${version}-linux-x64.tar.gz`
      : `node-v${version}-darwin-arm64.tar.gz`
  const sumsResponse = await fetch(`https://nodejs.org/dist/v${version}/SHASUMS256.txt`, { signal: AbortSignal.timeout(30_000) })
  if (!sumsResponse.ok) throw new Error(`SHASUMS256.txt answered ${sumsResponse.status}`)
  const sums = await sumsResponse.text()
  const line = sums.split(/\r?\n/).find((entry) => entry.trim().endsWith(archiveName))
  if (line === undefined) throw new Error(`No checksum line for ${archiveName}`)
  const pinned = line.trim().split(/\s+/)[0]
  if (!/^[0-9a-fA-F]{64}$/.test(pinned ?? '')) throw new Error('The checksum line was not a SHA-256')
  return {
    id: 'node',
    label: `Node.js ${version} LTS (${lts.lts})`,
    releaseIndex: 'https://nodejs.org/dist/index.json',
    artifact: `https://nodejs.org/dist/v${version}/${archiveName}`,
    verify: { type: 'sha256-pinned', sums: pinned.toLowerCase(), sig: null, keyring: null },
    platforms: [platform],
    trustedHosts: ['nodejs.org', '.nodejs.org'],
    sizeBytes: null,
    license: 'MIT'
  }
}

const main = async () => {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(USAGE)
    return
  }
  if (typeof args.url !== 'string' || !/^https?:\/\//i.test(args.url)) {
    throw new Error('--url is required and must be an http(s) URL where catalog.json will be hosted')
  }
  if (args.fixture && args.real !== null) throw new Error('Use either --fixture or --real, not both')
  if (args.artifact !== null && (args.fixture || args.real !== null)) {
    throw new Error('Use --artifact on its own (it describes one owner-provided package)')
  }
  if (args.real !== null && args.real !== 'node') throw new Error(`Unsupported real tool "${args.real}" (only "node" is implemented)`)

  const outDir = resolve(args.out)
  mkdirSync(outDir, { recursive: true })
  const keys = ensureKeys(outDir)

  let toolchains
  if (args.artifact !== null) {
    const TOOLS = new Set(['git', 'node', 'python', 'jdk', 'go', 'rust', 'dotnet', 'c-compiler', 'php', 'ruby'])
    if (typeof args.artifactUrl !== 'string' || !/^https?:\/\//i.test(args.artifactUrl)) {
      throw new Error('--artifact-url is required in artifact mode and must be the http(s) URL where YOU host this file')
    }
    if (typeof args.tool !== 'string' || !TOOLS.has(args.tool)) {
      throw new Error(`--tool must be one of: ${[...TOOLS].join(', ')}`)
    }
    if (typeof args.version !== 'string' || args.version.length === 0) {
      throw new Error('--version is required in artifact mode (shown to the user before install)')
    }
    const artifactPath = resolve(args.artifact)
    if (!existsSync(artifactPath)) throw new Error(`Artifact not found: ${artifactPath}`)
    if (Array.isArray(args.platforms) && args.platforms.length > 1) {
      throw new Error('One artifact is platform-specific; run once per platform and merge the catalogs')
    }
    const bytes = readFileSync(artifactPath)
    const digest = sha256(bytes)
    const platforms = [args.platform]
    const entry = {
      id: args.tool,
      label: args.label ?? `${args.tool} ${args.version}`,
      releaseIndex: null,
      artifact: args.artifactUrl,
      // The hash of YOUR file, pinned here; the app verifies the download against it.
      verify: { type: 'sha256-pinned', sums: digest, sig: null, keyring: null },
      platforms,
      trustedHosts: [new URL(args.artifactUrl).host],
      sizeBytes: bytes.length,
      license: args.license ?? null
    }
    toolchains = [entry]
    console.log(`owner artifact: ${artifactPath}`)
    console.log(`sha256:         ${digest}`)
    console.log(`hosts asked:    ${entry.trustedHosts.join(', ')}`)
  } else if (args.fixture) {
    const archive = buildFixtureTarGz({ binaryPath: args.fixtureNode, platform: args.platform })
    const artifactPath = join(outDir, 'fixture-node.tar.gz')
    writeFileSync(artifactPath, archive)
    const artifactUrl = args.url.replace(/catalog\.json$/, 'fixture-node.tar.gz')
    toolchains = [{
      id: 'node',
      label: 'Node.js fixture (offline test build)',
      releaseIndex: null,
      artifact: artifactUrl,
      verify: { type: 'sha256-pinned', sums: sha256(archive), sig: null, keyring: null },
      platforms: [args.platform],
      trustedHosts: [new URL(args.url).host],
      sizeBytes: archive.length,
      license: 'MIT'
    }]
    console.log(`fixture artifact: ${artifactPath}`)
  } else {
    // One command can publish a MULTI-PLATFORM catalog: `--platforms win-x64,linux-x64`
    // produces one signed entry per platform (the catalog document lists toolchains;
    // each carries its own platforms array, and the app matches against its own).
    const platforms = args.platforms ?? [args.platform]
    toolchains = []
    for (const platform of platforms) {
      const entry = await realNodeEntry(platform)
      // The catalog id is the lookup + store key, so a multi-platform document needs
      // UNIQUE ids plus an explicit `tool`; a single-platform document keeps the plain
      // id (which doubles as the tool) for back-compat.
      toolchains.push(platforms.length === 1 ? entry : { ...entry, id: `${entry.id}-${platform}`, tool: entry.id })
      console.log(`real entry: ${entry.label} ${platform} · pinned ${entry.verify.sums}`)
    }
  }

  const catalog = {
    catalogVersion: args.catalogVersion,
    signedBy: 'SXCLAW catalog publisher',
    minAppVersion: '0.1.0',
    signatureOk: false,
    fetchedAt: Date.now(),
    toolchains,
    languageRegistry: {}
  }
  const signature = cryptoSign(null, Buffer.from(canonicalJson(catalog), 'utf8'), keys.privateKeyPem).toString('base64')
  const envelope = { catalog, signature, algorithm: 'ed25519', keyId: `sxclaw-${args.catalogVersion}` }
  const catalogPath = join(outDir, 'catalog.json')
  writeFileSync(catalogPath, `${JSON.stringify(envelope, null, 2)}\n`)

  const configPath = join(outDir, 'sxclaw-catalog-config.json')
  writeFileSync(configPath, `${JSON.stringify({
    url: args.url,
    publicKeyPem: keys.publicKeyPem,
    keyId: envelope.keyId
  }, null, 2)}\n`)

  console.log(`\nkey pair:  ${keys.created ? 'CREATED' : 'existing'} (${join(outDir, 'sxclaw-private.pem')})`)
  console.log(`signed:    ${catalogPath}`)
  console.log(`config:    ${configPath}`)
  console.log(`\nNext: host catalog.json${args.fixture ? ' and fixture-node.tar.gz' : ''} at the URL you chose,`)
  console.log('then copy sxclaw-catalog-config.json into the app userData folder as catalog-config.json')
  console.log('(or the repo root in development) and open Environment → Available.')
}

main().catch((error) => {
  console.error(`catalog-publish failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
