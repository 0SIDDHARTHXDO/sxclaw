#!/usr/bin/env node
/**
 * SXCLAW bundled-runtime preparation (E8/E14 shipping) — run at BUILD time, never at
 * user runtime. It produces everything the installer needs so a fresh install can
 * hydrate its default runtime WITHOUT any network access and WITHOUT a hosted catalog.
 *
 * WHAT IT DOES
 *   1. Reads the Node.js release index and picks the latest LTS (or --version).
 *   2. Downloads the official win-x64 archive ONCE and verifies it against the
 *      publisher's own SHASUMS256.txt (the same integrity rule E8.3 applies at
 *      install time — the build step does not skip verification, it just does it
 *      earlier, against the publisher's hash).
 *   3. Places the archive + `bundled-runtimes.json` (the source of truth for bundled
 *      runtime versions) into the resources directory that electron-builder ships.
 *
 * The catalog system stays intact and remains the mechanism for OPTIONAL toolchains
 * and future updates; the bundled runtime simply removes it as a dependency for the
 * initial installation.
 *
 * USAGE
 *   node scripts/prepare-bundled-runtime.mjs                     # latest LTS, win-x64
 *   node scripts/prepare-bundled-runtime.mjs --version 24.22.1
 *   node scripts/prepare-bundled-runtime.mjs --fixture-node <exe>  # offline test build
 *
 * The fixture mode embeds a REAL executable so probes and E2E runs genuinely pass
 * without any network; it exists for tests and demos, not for release.
 */

import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const parseArgs = (argv) => {
  const args = { out: 'build/bundled', platform: 'win-x64', version: null, fixtureNode: null }
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i]
    const next = () => argv[++i]
    if (flag === '--out') args.out = next()
    else if (flag === '--platform') args.platform = next()
    else if (flag === '--version') args.version = next()
    else if (flag === '--fixture-node') args.fixtureNode = next()
    else if (flag === '--help' || flag === '-h') args.help = true
    else throw new Error(`Unknown argument: ${flag}`)
  }
  return args
}

const USAGE = `Usage:
  node scripts/prepare-bundled-runtime.mjs [--version <node version>] [--platform win-x64] [--out <dir>]
  node scripts/prepare-bundled-runtime.mjs --fixture-node <real executable> [--out <dir>]`

const sha256 = (data) => createHash('sha256').update(data).digest('hex')

const fetchJson = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`${url} answered ${response.status} ${response.statusText}`)
  return response.json()
}

const fetchText = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`${url} answered ${response.status} ${response.statusText}`)
  return response.text()
}

const fetchBinary = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(600_000) })
  if (!response.ok) throw new Error(`${url} answered ${response.status} ${response.statusText}`)
  return Buffer.from(await response.arrayBuffer())
}

const ARCHIVE_BY_PLATFORM = {
  'win-x64': (version) => `node-v${version}-win-x64.zip`,
  'linux-x64': (version) => `node-v${version}-linux-x64.tar.gz`,
  'darwin-arm64': (version) => `node-v${version}-darwin-arm64.tar.gz`,
  'darwin-x64': (version) => `node-v${version}-darwin-x64.tar.gz`
}

const main = async () => {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(USAGE)
    return
  }
  const platform = args.platform
  const archiveFor = ARCHIVE_BY_PLATFORM[platform]
  if (archiveFor === undefined) {
    throw new Error(`Unsupported platform "${platform}". Supported: ${Object.keys(ARCHIVE_BY_PLATFORM).join(', ')}`)
  }

  mkdirSync(args.out, { recursive: true })
  const manifestPath = join(args.out, 'bundled-runtimes.json')
  const previous = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, 'utf8'))
    : { bundledAt: null, runtimes: [] }

  let version
  let archiveName
  let archiveUrl
  let sourceSha256
  let artifactPath
  let sizeBytes

  if (args.fixtureNode !== null) {
    // OFFLINE TEST BUILD: the "runtime" is the caller-supplied real executable
    // (normally process.execPath), packaged in the store layout the app extracts.
    version = '0.0.0-fixture'
    archiveName = `node-${version}-${platform}.tar.gz`
    archiveUrl = `bundled:${archiveName}`
    const { gzipSync } = await import('node:zlib')
    const tar = (name, data, type = '0') => {
      const header = Buffer.alloc(512)
      header.write(name.slice(0, 100), 0, 'utf8')
      header.write('0000755\0', 100, 'utf8')
      header.write('0000000\0', 108, 'utf8')
      header.write('0000000\0', 116, 'utf8')
      header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 'utf8')
      header.write('00000000000\0', 136, 'utf8')
      header.write('        ', 148, 'utf8')
      header.write(type, 156, 'utf8')
      header.write('ustar\0', 257, 'utf8')
      header.write('00', 263, 'utf8')
      let sum = 0
      for (const byte of header) sum += byte
      header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'utf8')
      const padded = data.length % 512 === 0 ? data : Buffer.concat([data, Buffer.alloc(512 - (data.length % 512))])
      return Buffer.concat([header, padded])
    }
    const binary = readFileSync(args.fixtureNode)
    const exeName = platform === 'win-x64' ? 'bin/node.exe' : 'bin/node'
    const payload = Buffer.concat([
      tar('runtime/', Buffer.alloc(0), '5'),
      tar('bin/', Buffer.alloc(0), '5'),
      tar(exeName, binary),
      tar('version', Buffer.from(`${version}\n`))
    ])
    const archive = gzipSync(Buffer.concat([payload, Buffer.alloc(1024)]))
    artifactPath = join(args.out, archiveName)
    writeFileSync(artifactPath, archive)
    sourceSha256 = sha256(archive)
    sizeBytes = archive.length
    console.log(`fixture runtime: ${artifactPath} (${archive.length} bytes)`)
  } else {
    if (args.version === null) {
      const releases = await fetchJson('https://nodejs.org/dist/index.json')
      const lts = releases.find((release) => release.lts)
      if (lts === undefined) throw new Error('No LTS release found in the index')
      version = lts.version.replace(/^v/, '')
      console.log(`latest LTS: v${version} (${lts.lts})`)
    } else {
      version = args.version.replace(/^v/, '')
      console.log(`requested version: v${version}`)
    }
    archiveName = archiveFor(version)
    archiveUrl = `https://nodejs.org/dist/v${version}/${archiveName}`

    const sums = await fetchText(`https://nodejs.org/dist/v${version}/SHASUMS256.txt`)
    const line = sums.split(/\r?\n/).find((entry) => entry.trim().endsWith(archiveName))
    if (line === undefined) throw new Error(`No checksum line for ${archiveName} in SHASUMS256.txt`)
    sourceSha256 = line.trim().split(/\s+/)[0]
    if (!/^[0-9a-fA-F]{64}$/.test(sourceSha256 ?? '')) throw new Error('The checksum line was not a SHA-256')

    artifactPath = join(args.out, archiveName)
    if (existsSync(artifactPath)) {
      const existing = sha256(readFileSync(artifactPath))
      if (existing !== sourceSha256) {
        console.log(`cached archive hash mismatch (${existing}), re-downloading`)
        const body = await fetchBinary(archiveUrl)
        if (sha256(body) !== sourceSha256) throw new Error('Downloaded archive does not match the publisher checksum')
        writeFileSync(artifactPath, body)
      } else {
        console.log('cached archive verified against the publisher checksum')
      }
    } else {
      console.log(`downloading ${archiveUrl}`)
      const body = await fetchBinary(archiveUrl)
      if (sha256(body) !== sourceSha256) throw new Error('Downloaded archive does not match the publisher checksum')
      writeFileSync(artifactPath, body)
    }
    sizeBytes = archiveFor === undefined ? null : undefined
  }

  sizeBytes = sizeBytes === undefined ? (await import('node:fs')).statSync(artifactPath).size : sizeBytes
  const entry = {
    tool: 'node',
    version,
    platform,
    artifact: archiveName,
    sha256: sourceSha256,
    sizeBytes,
    sourceUrl: archiveUrl,
    sourceSha256
  }
  const runtimes = previous.runtimes.filter((item) => !(item.tool === entry.tool && item.platform === entry.platform))
  runtimes.push(entry)
  const manifest = { bundledAt: new Date().toISOString(), runtimes }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

  console.log(`manifest:   ${manifestPath}`)
  console.log(`entry:      node ${entry.version} ${entry.platform} · sha256 ${entry.sha256.slice(0, 16)}…`)
  console.log(`\nNext: the installer ships ${args.out}/ as extraResources; the app hydrates`)
  console.log('the runtime into its managed store on first run — offline, no catalog needed.')
}

main().catch((error) => {
  console.error(`prepare-bundled-runtime failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
