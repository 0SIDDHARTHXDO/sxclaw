import { createHash } from 'node:crypto'
import { readFileSync, mkdtempSync, readdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { crc32 } from 'node:zlib'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { ExtensionError, ExtensionService } from './extension-service'
import { parseJsonc } from './extension-jsonc'
import { installedExtensionSchema, extensionInstallReviewSchema, extensionsStateSchema } from '@openassist/shared-contracts'

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []
const servers: Server[] = []

afterAll(() => {
  for (const server of servers) server.close()
  for (const database of openDatabases) database.close()
  for (const directory of temporaryDirectories) rmSync(directory, { recursive: true, force: true })
}, process.env.SXCLAW_VSIX_CORPUS ? 240_000 : 30_000)

const u16le = (value: number): Buffer => {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16LE(value & 0xffff, 0)
  return buffer
}
const u32le = (value: number): Buffer => {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0, 0)
  return buffer
}

const buildZip = (entries: readonly { name: string; data: Buffer }[]): Buffer => {
  const body: Buffer[] = []
  const central: Array<{ name: Buffer; crc: number; size: number; offset: number }> = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const crc = crc32(entry.data) >>> 0
    const local = Buffer.concat([
      u32le(0x04034b50), u16le(20), u16le(0), u16le(0), u16le(0), u16le(0),
      u32le(crc), u32le(entry.data.length), u32le(entry.data.length),
      u16le(name.length), u16le(0), name
    ])
    central.push({ name, crc, size: entry.data.length, offset })
    body.push(local, entry.data)
    offset += local.length + entry.data.length
  }
  const records = central.map((item) => Buffer.concat([
    u32le(0x02014b50), u16le(0x031e), u16le(20), u16le(0), u16le(0), u16le(0), u16le(0),
    u32le(item.crc), u32le(item.size), u32le(item.size),
    u16le(item.name.length), u16le(0), u16le(0), u16le(0), u16le(0),
    u32le(0), u32le(item.offset), item.name
  ]))
  const centralSize = records.reduce((sum, record) => sum + record.length, 0)
  const eocd = Buffer.concat([
    u32le(0x06054b50), u16le(0), u16le(0), u16le(central.length), u16le(central.length),
    u32le(centralSize), u32le(offset), u16le(0)
  ])
  return Buffer.concat([...body, ...records, eocd])
}

const makeHarness = (fetchImpl?: typeof fetch) => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-extensions-'))
  temporaryDirectories.push(directory)
  const extensionsRoot = join(directory, 'extensions')
  const dbPath = join(directory, 'app.sqlite')
  const database = openDatabase(dbPath)
  openDatabases.push(database)
  const service = new ExtensionService({
    runtimeVersion: async () => '1.143.17232',
    extensions: database.extensions,
    extensionConfiguration: database.extensionConfiguration,
    extensionsRoot,
    ...(fetchImpl === undefined ? {} : { fetchImpl })
  })
  return { directory, extensionsRoot, dbPath, database, service }
}

describe('Open VSX query compatibility', () => {
  it('uses the full platform index beyond the ranked search window', async () => {
    const { service } = makeHarness(async url => {
      const request = new URL(String(url))
      expect(request.pathname).toBe('/api/-/query')
      expect(request.searchParams.get('targetPlatform')).toBe('universal')
      expect(request.searchParams.has('sortBy')).toBe(false)
      expect(request.searchParams.get('offset')).toBe('12000')
      const row = {namespace:'publisher', name:'library', version:'1.0.0'}
      return Response.json({extensions:[row,row], totalSize:24000})
    })
    const page = await service.search({query:'',offset:12000,limit:24,category:null,sortBy:'universal'})
    expect(page.results).toHaveLength(1)
    expect(page).toMatchObject({offset:12000,limit:2,hasMore:true,total:24000})
  })

  it('preserves category and text filters on targeted native searches', async () => {
    const { service } = makeHarness(async url => {
      const request = new URL(String(url))
      expect(request.pathname).toBe('/api/-/search')
      expect(request.searchParams.get('targetPlatform')).toBe(process.platform+'-'+process.arch)
      expect(request.searchParams.get('query')).toBe('test')
      expect(request.searchParams.get('category')).toBe('Debuggers')
      return Response.json({extensions:[], totalSize:0})
    })
    await service.search({query:'test',offset:0,limit:24,category:'Debuggers',sortBy:'native'})
  })

  it('finishes the last ranked page without requesting a forbidden index range', async()=>{
    const {service}=makeHarness(async url=>{
      expect(new URL(String(url)).searchParams.get('size')).toBe('4')
      return Response.json({totalSize:25000,extensions:[1,2,3,4].map(i=>({namespace:'pub',name:'x'+i,version:'1.0.0'}))})
    })
    const input={query:'',offset:9996,limit:24,category:null,sortBy:'downloads' as const}
    expect(await service.search(input)).toMatchObject({hasMore:false,limit:4,total:25000})
    await expect(service.search({...input,offset:10000})).rejects.toThrow('10,000')
  })

  it.runIf(process.env.SXCLAW_QA_FULL_INDEX === '1')('reads live universal and native registry pages',async()=>{
    const {service}=makeHarness()
    for(const sortBy of ['universal','native'] as const){
      const page=await service.search({query:'',offset:sortBy==='universal'?12000:0,limit:24,category:null,sortBy})
      expect(page.results).toHaveLength(24)
      expect(page.hasMore).toBe(true)
      console.log(sortBy,page.offset,page.results.length,page.total)
    }
  },40000)

  it('browses an empty query with the real downloadCount sorting field', async () => {
    const requested: URL[] = []
    const { service } = makeHarness(async (url) => {
      requested.push(new URL(String(url)))
      return new Response(JSON.stringify({ extensions: [], totalSize: 0 }), { headers: { 'content-type': 'application/json' } })
    })
    const page = await service.search({ query: '', offset: 0, limit: 24, category: null, sortBy: 'downloads' })
    expect(requested).toHaveLength(1)
    expect(requested[0]?.searchParams.get('sortBy')).toBe('downloadCount')
    expect(requested[0]?.searchParams.get('sortOrder')).toBe('desc')
    expect(requested[0]?.searchParams.has('query')).toBe(false)
    expect(page.total).toBe(0)
  })
})

const packageJson = (overrides: Record<string, unknown> = {}): Buffer =>
  Buffer.from(JSON.stringify({
    name: 'sample-language',
    publisher: 'acme',
    version: '1.0.0',
    displayName: 'Sample Language',
    description: 'A declarative test package.',
    contributes: {
      languages: [{
        id: 'sample',
        extensions: ['.sample', '.smp'],
        aliases: ['Sample'],
        configuration: './language-configuration.json'
      }],
      snippets: [{ language: 'sample', path: './snippets/sample.json' }]
    },
    ...overrides
  }), 'utf8')

const buildVsix = (manifest: Buffer, extra: readonly { name: string; data: Buffer }[] = []): Buffer =>
  buildZip([
    { name: 'extension/package.json', data: manifest },
    {
      name: 'extension/language-configuration.json',
      data: Buffer.from('// comment\n{"comments":{"lineComment":"//"},"brackets":[["{","}"]]}', 'utf8')
    },
    {
      name: 'extension/snippets/sample.json',
      data: Buffer.from(JSON.stringify({
        'Hello sample': { prefix: 'hello', body: ['say hello', '$1'], description: 'A greeting' }
      }), 'utf8')
    },
    ...extra
  ])

const writeVsix = (directory: string, name: string, bytes: Buffer): string => {
  const path = join(directory, name)
  writeFileSync(path, bytes)
  return path
}

describe('ExtensionService — declarative VSIX install and lifecycle', () => {
  it('installs languages + snippets into the managed directory and activates them', async () => {
    const harness = makeHarness()
    const vsix = writeVsix(harness.directory, 'sample.vsix', buildVsix(packageJson()))
    const extension = await harness.service.installFromVsixArchive(vsix, 'vsix')

    expect(extension).toMatchObject({
      id: 'acme.sample-language',
      version: '1.0.0',
      source: 'vsix',
      enabled: true,
      compatibility: 'compatible'
    })
    expect(extension.active.languages).toEqual(['sample'])
    expect(extension.active.snippets).toBe(1)
    expect(existsSync(join(harness.extensionsRoot, 'acme.sample-language-1.0.0', 'package.json'))).toBe(true)

    const state = harness.service.state()
    expect(state.activation.languages[0]).toMatchObject({
      id: 'sample',
      extensions: ['.sample', '.smp'],
      configuration: { comments: { lineComment: '//' }, brackets: [['{', '}']] }
    })
    expect(state.activation.snippets[0]).toMatchObject({
      language: 'sample',
      name: 'Hello sample',
      prefixes: ['hello'],
      body: ['say hello', '$1'],
      description: 'A greeting'
    })
  })

  it('keeps global snippets scoped and bounded even with duplicate and invalid scopes', async () => {
    const harness = makeHarness()
    const vsix = writeVsix(harness.directory, 'global.vsix', buildVsix(packageJson({
      contributes: { snippets: [{ path: './global.code-snippets' }] }
    }), [{ name:'extension/global.code-snippets', data:Buffer.from(JSON.stringify({
      shared: {prefix:'sx', body:'shared', scope:'typescript, javascript,typescript'},
      everywhere: {prefix:'all', body:'all'},
      invalid: {prefix:'invalid', body:'invalid', scope:'../../x'},
      malformed: {prefix:'broken', body:'broken', scope:42}
    })) }]))
    await harness.service.installFromVsixArchive(vsix, 'vsix')
    const snippets = harness.service.state().activation.snippets
    expect(snippets.map(s => [s.name,s.language])).toEqual([
      ['shared','typescript'], ['shared','javascript'], ['everywhere','*']
    ])
  })

  it('reports snippet-only packages as compatible, including after reload', async () => {
    const harness = makeHarness()
    const vsix = writeVsix(harness.directory, 'snippets.vsix', buildVsix(packageJson({
      contributes: { snippets: [{ language: 'typescript', path: './snippets/sample.json' }] }
    })))
    const extension = await harness.service.installFromVsixArchive(vsix, 'vsix')
    expect(extension.active.languages).toEqual([])
    expect(extension.active.snippets).toBeGreaterThan(0)
    expect(extension.status).toBe('verified-compatible')
    expect(harness.service.state().installed[0]?.status).toBe('verified-compatible')
  })

  it('refuses a VS Code API package before writing anything', async () => {
    const harness = makeHarness()
    const vsix = writeVsix(harness.directory, 'code.vsix', buildVsix(packageJson({ main: './out/extension.js' })))
    await expect(harness.service.installFromVsixArchive(vsix, 'vsix')).rejects.toMatchObject({ code: 'E-EXT-VSCODE-API' })
    expect(harness.database.extensions.list()).toEqual([])
    expect(existsSync(join(harness.extensionsRoot, 'acme.sample-language-1.0.0'))).toBe(false)
  })

  it('streams multiple chunks to review and keeps large runtime archives behind a digest', async () => {
    const bytes = buildVsix(packageJson({ main:'./out/extension.js' }))
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const check = (hash:string | undefined, size?:number) => makeHarness(async input => {
      if (!String(input).endsWith('.vsix')) return Response.json({files:{download:'https://open-vsx.org/runtime.vsix',sha256:hash}})
      const body = new ReadableStream<Uint8Array>({start(controller) {
        controller.enqueue(bytes.subarray(0,19))
        controller.enqueue(bytes.subarray(19))
        controller.close()
      }})
      return new Response(body,{headers:size ? {'content-length':String(size)} : {}})
    }).service.reviewRegistryInstall('acme','sample-language','1.0.0',true)
    await expect(check(sha256)).resolves.toMatchObject({sha256,tier:'runtime'})
    await expect(check('0'.repeat(64))).rejects.toMatchObject({code:'E-EXT-DOWNLOAD'})
    await expect(check(undefined, 153349129)).rejects.toMatchObject({code:'E-EXT-LIMIT'})
    await expect(check(sha256, 268435457)).rejects.toMatchObject({code:'E-EXT-LIMIT'})
  })

  it.runIf(process.env.SXCLAW_QA_KILO_REGISTRY === '1' && process.platform === 'win32' && process.arch === 'x64')(
    'reviews the published Kilo Windows runtime archive using the catalog checksum',async()=>{
      const harness=makeHarness()
      const review=await harness.service.reviewRegistryInstall('kilocode','kilo-code','7.8.40',true)
      expect(review).toMatchObject({name:'kilo-code',tier:'runtime',sha256:'e777ef234999ad5228c0b054dec168ff00848807dbe6375f922c0b172951ca85'})
      expect(harness.database.extensions.list()).toEqual([])
    },1_850_000
  )

  it.each([false, true])('distinguishes a stalled VSIX from a progressing download, stalled=%s',async stalled=>{
    const bytes = buildVsix(packageJson({main:'entry.js',engines:{vscode:'^1.90.0'}}))
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const harness=makeHarness(async (input,options)=>{
      if(!String(input).endsWith('.vsix')) return Response.json({files:{download:'https://open-vsx.org/sample.vsix',sha256}})
      const signal=options!.signal!
      let i=0
      const stream=new ReadableStream<Uint8Array>({
        async pull(controller){
          await vi.advanceTimersByTimeAsync(stalled ? 91_000 : 65_000)
          signal.throwIfAborted()
          const width=Math.ceil(bytes.length/5)
          controller.enqueue(Uint8Array.from(bytes.subarray(i*width,(i+1)*width)))
          if(++i===5) controller.close()
        }
      },{highWaterMark:0})
      return new Response(stream)
    })
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    try{
      const review=harness.service.reviewRegistryInstall('acme','sample-language','1.0.0',true)
      if(stalled) await expect(review).rejects.toThrow('No download progress')
      else await expect(review).resolves.toMatchObject({sha256,tier:'runtime'})
      expect(harness.database.extensions.list()).toEqual([])
      // A successful review keeps only its single-use token expiry timer.
      expect(vi.getTimerCount()).toBe(stalled ? 0 : 1)
    }finally{vi.useRealTimers()}
  })

  it.each([
    {extensionPack:['example.language']},
    {extensionDependencies:['example.language']},
    {contributes:{iconThemes:[{id:'night',path:'./icons.json'}]}},
    {contributes:{localizations:[{languageId:'en'}]}},
    {contributes:{jsonValidation:[{fileMatch:'invoice.json',url:'./invoice.json'}]}}
  ])('routes declarative workspace contributions to runtime review: %j', async entry => {
    const bytes = buildVsix(packageJson(entry))
    const harness = makeHarness(async input => String(input).endsWith('.vsix')
      ? new Response(Uint8Array.from(bytes))
      : Response.json({files:{download:'https://open-vsx.org/bundle.vsix'}}))
    const review = await harness.service.reviewRegistryInstall('acme','sample-language','1.0.0',true)
    expect(review.tier).toBe('runtime')
    expect(harness.database.extensions.list()).toEqual([])
  })

  it('reviews required hosts, packs, API proposals and dependencies before installing', async () => {
    const bytes = buildVsix(packageJson({
      main: 'entry.js', engines: {vscode:'^1.90.0'}, extensionPack:['one.two'],
      extensionDependencies:['first.dep','first.dep'], enabledApiProposals:['testApi@2']
    }))
    const harness = makeHarness(async input => String(input).endsWith('.vsix')
      ? new Response(Uint8Array.from(bytes))
      : Response.json({files:{download:'https://open-vsx.org/sample.vsix'}}))
    const review = await harness.service.reviewRegistryInstall('acme','sample-language','1.0.0',true)
    expect(review.requirements).toEqual({
      status:'matches', host:'1.143.17232', engine:'^1.90.0', dependencies:['first.dep'],
      bundled:['one.two'], proposed:['testApi@2'], limited:false,
      notes:expect.arrayContaining([expect.stringContaining('runs code'),expect.stringContaining('required extensions')])
    })
    expect(harness.database.extensions.list()).toEqual([])
  })

  it.each(['customEditors','markdown.previewStyles','problemMatchers','languageModelTools',
    'keybindings','configuration','commands','menus','viewsContainers','views','walkthroughs','terminalProfiles','notebookRenderer','resourceLabelFormatters','sandboxFutureContribution'])(
    'routes host contributions without a main entry through review (%s)', async key => {
      const bytes = buildVsix(packageJson({ contributes: { [key]: ['sample'] } }))
      const h = makeHarness(async input => String(input).endsWith('.vsix')
        ? new Response(Uint8Array.from(bytes))
        : Response.json({files:{download:'https://open-vsx.org/host.vsix'}}))
      const review = await h.service.reviewRegistryInstall('acme','sample-language','1.0.0',true)
      expect(review.tier).toBe('runtime')
      expect(extensionInstallReviewSchema.parse(review).hostContributions).toEqual([key])
      expect(review.unsupported).toEqual([])
      let identity
      await h.service.installReviewed(review.token, async (_, expected) => { identity = expected })
      expect(identity).toEqual({id:'acme.sample-language',version:'1.0.0'})
    })

  it('preserves typed defaults alongside a language contribution using the full host', async () => {
    const h = makeHarness()
    const manifest = JSON.parse(packageJson({}).toString('utf8'))
    manifest.contributes.configuration = {properties:{'sample.limit':{type:'integer',default:42}}}
    const file = writeVsix(h.directory,'mixed.vsix',buildVsix(Buffer.from(JSON.stringify(manifest))))
    await expect(h.service.installFromVsixArchive(file,'vsix')).rejects.toMatchObject({code:'E-EXT-VSCODE-API'})
    const install = vi.fn(async()=>{})
    await h.service.installLocalRuntime(file,install)
    expect(install).toHaveBeenCalledWith(expect.any(String),{id:'acme.sample-language',version:'1.0.0'})
  })

  it('keeps native language highlighting when a grammar also ships problem matchers', async () => {
    const h = makeHarness()
    const manifest = JSON.parse(packageJson({}).toString('utf8'))
    manifest.contributes.problemMatchers = [{name:'cc',owner:'compiler'}]
    const file = writeVsix(h.directory,'language.vsix',buildVsix(Buffer.from(JSON.stringify(manifest))))
    await h.service.installFromVsixArchive(file,'vsix')
    expect(h.service.state().activation.languages.length).toBeGreaterThan(0)
  })

  it('checks platform in the VSIX XML even without package metadata', async () => {
    const h=makeHarness()
    const install=vi.fn(async()=>{})
    const foreign=process.platform==='win32'?'linux-x64':'win32-x64'
    const xml=(platform:string)=>'<PackageManifest><Metadata><!-- <Identity TargetPlatform="universal"/> -->'+
      '<Identity Publisher="acme" Id="sample-language" TargetPlatform = "' + platform + '"/></Metadata></PackageManifest>'
    const run=(platform:string)=>h.service.installLocalRuntime(writeVsix(h.directory,platform+'.vsix',
      buildVsix(packageJson({main:'extension.js'}),[{name:'extension.vsixmanifest',data:Buffer.from(xml(platform))}])),install)
    await expect(run(foreign)).rejects.toMatchObject({code:'E-EXT-UNSUPPORTED'})
    expect(install).not.toHaveBeenCalled()
    await run(process.platform+'-'+process.arch)
    await run('universal')
    expect(install).toHaveBeenCalledTimes(2)
  })

  it('rejects incompatible native binaries and passes universal packages to the host', async () => {
    const h = makeHarness()
    const incompatible = process.platform === 'win32' ? 'linux-x64' : 'win32-x64'
    const install = (targetPlatform: string) => {
      const bytes = buildVsix(packageJson({main:'extension.js', __metadata: {targetPlatform}}))
      const file = writeVsix(h.directory, targetPlatform+'.vsix', bytes)
      return h.service.installLocalRuntime(file, async (_, expected) => {
        expect(expected).toEqual({id:'acme.sample-language',version:'1.0.0'})
      })
    }
    await expect(install(incompatible)).rejects.toThrow(/universal VSIX/)
    await expect(install('universal')).resolves.toBeUndefined()
  })

  it('suggests the newest older stable release for the same ID and platform without installing it', async () => {
    const bytes = buildVsix(packageJson({main:'bundle.js', engines:{vscode:'^1.200.0'}}))
    const base = { namespace:'Acme', name:'sample-language', targetPlatform:'universal', engines:{vscode:'^1.100.0'},
      files:{download:'https://open-vsx.org/old.vsix', sha256:'https://open-vsx.org/old.sha256'} }
    const requests: string[] = []
    const h = makeHarness(async input => {
      const url = String(input)
      requests.push(url)
      if (url.endsWith('future.vsix')) return new Response(Uint8Array.from(bytes))
      if (url.includes('/-/query?')) return Response.json({extensions:[
        {...base,version:'0.3.0'}, {...base,version:'0.10.0'}, {...base,version:'0.9.0'},
        {...base,version:'0.11.0',namespace:'other'}, {...base,version:'0.12.0',targetPlatform:'other'},
        {...base,version:'0.13.0',deprecated:true}, {...base,version:'0.14.0-beta.1'},
        {...base,version:'0.15.0',engines:{vscode:'^1.200.0'}}, {...base,version:'0.16.0',files:{}},
        {...base,version:'0.17.0',preRelease:true}, {...base,version:'1.1.0'}
      ]})
      return Response.json({files:{download:'https://open-vsx.org/future.vsix'}})
    })
    await expect(h.service.reviewRegistryInstall('acme','sample-language','1.0.0',true))
      .rejects.toMatchObject({code:'E-EXT-UNSUPPORTED', message:expect.stringContaining('review 0.10.0')})
    expect(requests.filter(url=>url.endsWith('.vsix'))).toEqual(['https://open-vsx.org/future.vsix'])
    expect(readdirSync(h.extensionsRoot)).toEqual([])
  })

  it.runIf(process.env.SXCLAW_QA_VERSION_HINT === '1')('reviews the actual earlier API-compatible release without executing it', async () => {
    const h = makeHarness()
    await expect(h.service.reviewRegistryInstall('harehare','vscode-mq','0.11.1',true))
      .rejects.toMatchObject({code:'E-EXT-UNSUPPORTED', message:expect.stringContaining('review 0.10.0')})
    const offer = await h.service.reviewRegistryInstall('harehare','vscode-mq','0.10.0',true)
    expect(offer.requirements?.status).toBe('matches')
    expect(offer.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(h.database.extensions.list()).toEqual([])
  }, 120_000)

  it('refuses future API versions before passing a local or registry archive to the host', async () => {
    const bytes = buildVsix(packageJson({browser:'bundle.js', engines:{vscode:'^1.200.0'}}))
    const harness = makeHarness(async input => String(input).endsWith('.vsix')
      ? new Response(Uint8Array.from(bytes))
      : Response.json({files:{download:'https://open-vsx.org/future.vsix'}}))
    const file = join(harness.directory,'future.vsix')
    writeFileSync(file, bytes)
    const error = {code:'E-EXT-UNSUPPORTED',message:expect.stringContaining('1.200.0')}
    await expect(harness.service.reviewRegistryInstall('acme','sample-language','1.0.0',true)).rejects.toMatchObject(error)
    await expect(harness.service.installLocalRuntime(file, async () => { throw Error('unexpected install') })).rejects.toMatchObject(error)
    expect(readdirSync(harness.extensionsRoot)).toEqual([])
  })

  // Explicit network qualification. Download and inspect package manifests,
  // without activating publisher code or granting extension permissions.
  it.runIf(process.env.SXCLAW_QA_PUBLISHERS === '1').each([
    'usernamehw.errorlens','dbaeumer.vscode-eslint','redhat.vscode-yaml',
    'vscode-icons-team.vscode-icons','vscodevim.vim','tamasfe.even-better-toml',
    'yzhang.markdown-all-in-one','esbenp.prettier-vscode','formulahendry.code-runner',
    'ritwickdey.liveserver','foxundermoon.shell-format','PKief.material-icon-theme'
  ])('Open VSX publisher review %s',async id=>{
    const [ns,name]=id.split('.')
    const response=await fetch('https://open-vsx.org/api/'+ns+'/'+name+'/latest',{signal:AbortSignal.timeout(30000)})
    expect(response.ok).toBe(true)
    const {version}=await response.json() as {version:string}
    const harness=makeHarness()
    const review=await harness.service.reviewRegistryInstall(ns!,name!,version,true)
    expect((review.namespace+'.'+review.name).toLowerCase()).toBe(id.toLowerCase())
    expect(review.version).toBe(version)
    if (review.tier === 'runtime') expect(review.requirements?.host).toBe('1.143.17232')
    expect(harness.database.extensions.list()).toEqual([])
    console.log('OPENVSX_REVIEW',id,version,review.tier,review.sha256 ? 'digest checked':'no digest')
  },300000)

  it('selects the native registry artifact and validates a checksum file', async () => {
    const bytes = buildVsix(packageJson({ icon: 'icon.png' }))
    const checksum = createHash('sha256').update(bytes).digest('hex')
    const requested: string[] = []
    const target = `${process.platform}-${process.arch}`
    const harness = makeHarness(async (input) => {
      const path = new URL(String(input)).pathname
      requested.push(path)
      if (path === '/api/acme/sample-language/1.0.0') return Response.json({ targetPlatform: 'alpine-arm64', files: { download: 'https://open-vsx.org/wrong.vsix' } })
      if (path === `/api/acme/sample-language/${target}/1.0.0`) return Response.json({ version: '1.0.0', targetPlatform: target, files: { download: 'https://open-vsx.org/native.vsix', sha256: 'https://open-vsx.org/native.sha256' } })
      if (path === '/native.sha256') return new Response(checksum + '\n')
      if (path === '/native.vsix') return new Response(new Uint8Array(bytes))
      return new Response('', {status:404})
    })
    const review = await harness.service.reviewRegistryInstall('acme', 'sample-language', '1.0.0')
    expect(review.sha256).toBe(checksum)
    expect(requested).not.toContain('/wrong.vsix')
    const installed = await harness.service.installReviewed(review.token)
    expect(installed.iconPath).toBe('icon.png')
    expect(harness.service.state().installed[0]?.iconPath).toBe('icon.png')
  })

  it('refuses mismatched checksum files and packages unavailable for this platform', async () => {
    const bytes = buildVsix(packageJson())
    const harness = makeHarness(async (input) => {
      const path = new URL(String(input)).pathname
      if (path.endsWith('/1.0.0')) return Response.json({files:{download:'https://open-vsx.org/pkg.vsix',sha256:'https://open-vsx.org/checksum'}})
      if (path === '/checksum') return new Response('a'.repeat(64))
      return new Response(new Uint8Array(bytes))
    })
    await expect(harness.service.reviewRegistryInstall('acme', 'sample-language', '1.0.0')).rejects.toMatchObject({code:'E-EXT-DOWNLOAD'})
    expect(harness.service.state().installed).toEqual([])
    const absent = makeHarness(async (input) => {
      const path = new URL(String(input)).pathname
      return path === '/api/acme/sample-language/1.0.0'
        ? Response.json({targetPlatform:'alpine-arm64',files:{download:'https://open-vsx.org/wrong.vsix'}})
        : new Response('', {status:404})
    })
    await expect(absent.service.reviewRegistryInstall('acme', 'sample-language', '1.0.0')).rejects.toMatchObject({code:'E-EXT-UNSUPPORTED'})
  })

  it('keeps the inventory usable when many language bundles share a profile', async () => {
    const h = makeHarness()
    for (let i = 0; i < 3; i++) {
      const bytes = buildVsix(packageJson({ name: 'pack-' + i, contributes: {
        languages: Array.from({length: 80}, (_, n) => ({id:'language-' + i + '-' + n, extensions:['.lang'+n]}))
      }}))
      await h.service.installFromVsixArchive(writeVsix(h.directory, i+'.vsix', bytes),'vsix')
    }
    const state = extensionsStateSchema.parse(h.service.state())
    expect(state.installed).toHaveLength(3)
    expect(state.activation.languages).toHaveLength(200)
    expect(state.activation.notes.join(' ')).toContain('active language limit')
  })

  it('reviews a large keymap without a code entry and blocks the wrong platform even for data packages', async () => {
    const h = makeHarness()
    const keymap = buildVsix(packageJson({ contributes: {keybindings:[
      {command:'editor.action.commentLine',key:'ctrl+/'}
    ]}, padding:' '.repeat(530000) }))
    const file = writeVsix(h.directory,'keymap.vsix',keymap)
    await expect(h.service.installFromVsixArchive(file,'vsix')).rejects.toMatchObject({code:'E-EXT-VSCODE-API'})
    const install = vi.fn(async()=>{})
    await h.service.installLocalRuntime(file,install)
    expect(install).toHaveBeenCalledOnce()
    const targetPlatform = process.platform === 'win32' ? 'linux-x64' : 'win32-x64'
    const other = writeVsix(h.directory,'other.vsix',buildVsix(packageJson({ __metadata: { targetPlatform } })))
    await expect(h.service.installFromVsixArchive(other,'vsix')).rejects.toMatchObject({code:'E-EXT-UNSUPPORTED'})
    expect(h.service.state().installed).toEqual([])
  })

  it('installs valid theme-only packages through both local and reviewed registry paths', async () => {
    const manifest = packageJson({ contributes: {themes:[{label:'Acme Night',path:'./theme.json',uiTheme:'vs-dark'}]} })
    const bytes = buildVsix(manifest,[{name:'extension/theme.json',data:Buffer.from(JSON.stringify({colors:{'editor.background':'#123456'},tokenColors:[]}))}])
    const local = makeHarness()
    const installed = await local.service.installFromVsixArchive(writeVsix(local.directory,'theme.vsix',bytes),'vsix')
    expect(installed.status).toBe('verified-compatible')
    expect(installed.active.themes).toHaveLength(1)
    const registry = makeHarness(async (input) => new URL(String(input)).pathname.endsWith('.vsix')
      ? new Response(new Uint8Array(bytes))
      : Response.json({files:{download:'https://open-vsx.org/theme.vsix'}}))
    const review = await registry.service.reviewRegistryInstall('acme','sample-language','1.0.0')
    expect((await registry.service.installReviewed(review.token)).active.themes).toHaveLength(1)
  })

  it('resolves nested TextMate palettes, respects color overrides and confines package paths',async()=>{
    const h=makeHarness()
    const manifest=packageJson({contributes:{themes:[{label:'Night',path:'themes/night.json'},{label:'Unsafe',path:'themes/bad.json'}]}})
    const palette='<plist><dict><key>settings</key><array>'+
      '<dict><key>settings</key><dict><key>background</key><string>#101010</string><key>foreground</key><string>#dddddd</string></dict></dict>'+
      '<dict><key>scope</key><string>keyword</string><key>settings</key><dict><key>foreground</key><string>#ef3344</string></dict></dict>'+
      '</array></dict></plist>'
    const bytes=buildVsix(manifest,[
      {name:'extension/themes/night.json',data:Buffer.from(JSON.stringify({tokenColors:'./night.tmTheme',colors:{'editor.background':'#121212'}}))},
      {name:'extension/themes/night.tmTheme',data:Buffer.from(palette)},
      {name:'extension/themes/bad.json',data:Buffer.from(JSON.stringify({tokenColors:'../../outside.tmTheme',colors:{'editor.background':'#111111'}}))}
    ])
    await h.service.installFromVsixArchive(writeVsix(h.directory,'night.vsix',bytes),'vsix')
    const activation=h.service.state().activation
    expect(activation.themes[0]).toMatchObject({colors:{'editor.background':'#121212','editor.foreground':'#dddddd'},
      tokenColors:[{scopes:['keyword'],foreground:'#ef3344'}]})
    expect(activation.notes.join(' ')).toContain('non-local TextMate palette')
  })

  it('refuses a theme-only package with a missing theme file', async () => {
    const harness = makeHarness()
    const manifest = Buffer.from(JSON.stringify({
      name: 'only-theme',
      publisher: 'acme',
      version: '1.0.0',
      contributes: { themes: [{ label: 'Acme', path: './theme.json' }] }
    }), 'utf8')
    const vsix = writeVsix(harness.directory, 'theme.vsix', buildZip([{ name: 'extension/package.json', data: manifest }]))
    await expect(harness.service.installFromVsixArchive(vsix, 'vsix')).rejects.toMatchObject({ code: 'E-EXT-UNSUPPORTED' })
    expect(harness.database.extensions.list()).toEqual([])
  })

  it('keeps themes from multiple packs available beyond ten and reads sibling includes', async () => {
    const harness = makeHarness()
    const colors = Object.fromEntries(Array.from({length:120},(_,index)=>[`some.color.${index}`,'#112233']))
    colors['editor.background']='#223344'
    const theme = Buffer.from(JSON.stringify({colors,tokenColors:[]}))
    for (const name of ['first-pack','second-pack']) {
      const themes = Array.from({length:25},(_,index)=>({label:`Theme ${index}`,path:'themes/night.json'}))
      const archive=buildVsix(packageJson({name,contributes:{themes}}),[
        {name:'extension/themes/night.json',data:Buffer.from('{"include":"../base.json"}')},
        {name:'extension/base.json',data:theme}
      ])
      await harness.service.installFromVsixArchive(writeVsix(harness.directory,`${name}.vsix`,archive),'vsix')
    }
    expect(harness.service.state().activation.themes).toHaveLength(50)
    expect(harness.service.state().activation.themes.every(theme=>theme.colors['editor.background']==='#223344')).toBe(true)
  })

  it('selects the canonical grammar even when a macro is first and retains helper scopes', async () => {
    const harness = makeHarness()
    const grammars = [
      { language: 'cpp', scopeName: 'source.cpp.embedded.macro', path: 'macro.json' },
      { language: 'cpp', scopeName: 'source.cpp', path: 'cpp.json' },
      { scopeName: 'source.c.platform', path: 'platform.json' }
    ]
    const archive = buildVsix(packageJson({contributes:{languages:[{id:'cpp',extensions:['.cpp']}],grammars}}),
      grammars.map(g => ({name:'extension/'+g.path, data:Buffer.from(JSON.stringify({scopeName:g.scopeName,patterns:[]}))})))
    const ext = await harness.service.installFromVsixArchive(writeVsix(harness.directory,'cpp.vsix',archive),'vsix')
    expect(harness.service.state().activation.grammars.map(g=>g.language)).toEqual([null,'cpp',null])
    expect((await harness.service.readGrammar(ext.id,'source.c.platform')).content).toContain('source.c.platform')
  })

  it('activates a contributed TextMate grammar and serves its text by scope (Milestone 40)', async () => {
    const harness = makeHarness()
    const manifest = Buffer.from(JSON.stringify({
      name: 'grammar-pack',
      publisher: 'acme',
      version: '2.0.0',
      contributes: {
        languages: [{ id: 'sample', extensions: ['.sample'] }],
        grammars: [{ language: 'sample', scopeName: 'source.sample', path: './syntaxes/sample.tmLanguage.json' }]
      }
    }), 'utf8')
    const grammar = Buffer.from(JSON.stringify({
      scopeName: 'source.sample',
      patterns: [{ match: '\bhola\b', name: 'keyword.control.sample' }]
    }), 'utf8')
    const vsix = writeVsix(
      harness.directory,
      'grammar.vsix',
      buildVsix(manifest, [{ name: 'extension/syntaxes/sample.tmLanguage.json', data: grammar }])
    )
    const extension = await harness.service.installFromVsixArchive(vsix, 'vsix')
    expect(extension.compatibility).toBe('compatible')
    expect(extension.unsupported).toEqual([])
    expect(extension.active.grammars).toEqual(['source.sample'])

    const activation = harness.service.state().activation
    expect(activation.grammars[0]).toMatchObject({
      language: 'sample',
      scopeName: 'source.sample',
      path: 'syntaxes/sample.tmLanguage.json'
    })
    const source = await harness.service.readGrammar('acme.grammar-pack', 'source.sample')
    expect(source).toMatchObject({ id: 'acme.grammar-pack', language: 'sample', scopeName: 'source.sample' })
    expect(source.content).toContain('keyword.control.sample')

    // A scope the extension does not contribute is refused, not guessed.
    await expect(harness.service.readGrammar('acme.grammar-pack', 'source.other')).rejects.toMatchObject({ code: 'E-EXT-UNKNOWN' })
    // A disabled extension serves no grammar text.
    harness.service.setEnabled('acme.grammar-pack', false)
    await expect(harness.service.readGrammar('acme.grammar-pack', 'source.sample')).rejects.toMatchObject({ code: 'E-EXT-UNKNOWN' })
  })

  it('skips a grammar path that escapes the package and records why', async () => {
    const harness = makeHarness()
    const manifest = Buffer.from(JSON.stringify({
      name: 'grammar-escape',
      publisher: 'acme',
      version: '1.0.0',
      contributes: {
        languages: [{ id: 'escape', extensions: ['.esc'] }],
        grammars: [{ language: 'escape', scopeName: 'source.escape', path: '../../../outside.tmLanguage.json' }]
      }
    }), 'utf8')
    const vsix = writeVsix(harness.directory, 'grammar-escape.vsix', buildVsix(manifest))
    const extension = await harness.service.installFromVsixArchive(vsix, 'vsix')
    expect(extension.active.grammars).toEqual([])
    const activation = harness.service.state().activation
    expect(activation.grammars).toEqual([])
    expect(activation.notes.join(' ')).toContain('leaves the extension directory')
  })

  it('routes grammar-only overrides for a built-in language to the host', async () => {
    const h=makeHarness()
    const grammars=[{language:'cpp',scopeName:'source.cpp',path:'./cpp.json'}]
    const bytes=buildVsix(packageJson({contributes:{grammars}}),[
      {name:'extension/cpp.json',data:Buffer.from('{"scopeName":"source.cpp","patterns":[]}')}
    ])
    const file=writeVsix(h.directory,'override.vsix',bytes)
    await expect(h.service.installFromVsixArchive(file,'vsix')).rejects.toMatchObject({code:'E-EXT-VSCODE-API'})
    const install=vi.fn(async()=>{})
    await h.service.installLocalRuntime(file,install)
    expect(install).toHaveBeenCalledTimes(1)
  })

  it('ignores a grammar for a language the package does not declare', async () => {
    const harness = makeHarness()
    const manifest = Buffer.from(JSON.stringify({
      name: 'grammar-foreign',
      publisher: 'acme',
      version: '1.0.0',
      contributes: {
        languages: [{ id: 'mine', extensions: ['.mine'] }],
        grammars: [{ language: 'javascript', scopeName: 'source.js', path: './syntaxes/js.json' }]
      }
    }), 'utf8')
    const vsix = writeVsix(harness.directory, 'grammar-foreign.vsix', buildVsix(manifest))
    const extension = await harness.service.installFromVsixArchive(vsix, 'vsix')
    expect(extension.active.grammars).toEqual([])
    expect(harness.service.state().activation.notes.join(' ')).toContain('language the package declares')
  })

  it('installs a Tier 1 package only when it opts in, and starts it only after permissions are approved', async () => {
    const harness = makeHarness()
    const manifest = Buffer.from(JSON.stringify({
      name: 'tier-one',
      publisher: 'acme',
      version: '1.0.0',
      displayName: 'Tier One',
      main: './out/extension.js',
      sxclaw: { tier: 1, permissions: ['commands', 'notifications', 'fs'] },
      contributes: {}
    }), 'utf8')
    const source = Buffer.from('exports.activate = () => {}\n', 'utf8')
    const vsix = writeVsix(
      harness.directory,
      'tier-one.vsix',
      buildVsix(manifest, [{ name: 'extension/out/extension.js', data: source }])
    )
    const extension = await harness.service.installFromVsixArchive(vsix, 'vsix')
    expect(extension.tier).toBe(1)
    expect(installedExtensionSchema.safeParse(extension).success).toBe(true)
    // An unknown permission ("fs") is never stored as declarable.
    expect(extension.permissions).toEqual({ declared: ['commands', 'notifications'], approved: [] })

    // Nothing runs before an explicit grant.
    await expect(harness.service.hostLaunchPlan('acme.tier-one')).rejects.toMatchObject({ code: 'E-EXT-PERMISSIONS' })

    const approved = harness.service.setPermissions('acme.tier-one', ['commands', 'notifications', 'fs'] as unknown as Array<'commands'>)
    expect(approved.permissions.approved).toEqual(['commands', 'notifications'])
    const plan = await harness.service.hostLaunchPlan('acme.tier-one')
    expect(plan.filename).toBe('out/extension.js')
    expect(plan.source).toContain('exports.activate')
    expect(plan.permissions).toEqual(['commands', 'notifications'])

    // Revoking stops future launches; only the declared set can ever be approved.
    harness.service.setPermissions('acme.tier-one', [])
    await expect(harness.service.hostLaunchPlan('acme.tier-one')).rejects.toMatchObject({ code: 'E-EXT-PERMISSIONS' })
    expect(harness.service.state().installed[0]?.permissions.approved).toEqual([])
  })

  it('refuses a Tier 1 entry that is missing from the package', async () => {
    const harness = makeHarness()
    const manifest = Buffer.from(JSON.stringify({
      name: 'tier-one-missing',
      publisher: 'acme',
      version: '1.0.0',
      main: './out/nope.js',
      sxclaw: { tier: 1, permissions: ['commands'] }
    }), 'utf8')
    const vsix = writeVsix(harness.directory, 'tier-one-missing.vsix', buildVsix(manifest))
    await expect(harness.service.installFromVsixArchive(vsix, 'vsix')).rejects.toMatchObject({ code: 'E-EXT-MANIFEST' })
  })

  it('still refuses a main entry that does not opt in to Tier 1', async () => {
    const harness = makeHarness()
    const manifest = Buffer.from(JSON.stringify({
      name: 'plain-main',
      publisher: 'acme',
      version: '1.0.0',
      main: './out/extension.js',
      contributes: { languages: [{ id: 'plain', extensions: ['.plain'] }] }
    }), 'utf8')
    const vsix = writeVsix(
      harness.directory,
      'plain-main.vsix',
      buildVsix(manifest, [{ name: 'extension/out/extension.js', data: Buffer.from('', 'utf8') }])
    )
    await expect(harness.service.installFromVsixArchive(vsix, 'vsix')).rejects.toMatchObject({ code: 'E-EXT-VSCODE-API' })
  })

  it('disable removes contributions from activation; enable restores them; uninstall deletes files', async () => {
    const harness = makeHarness()
    const vsix = writeVsix(harness.directory, 'sample.vsix', buildVsix(packageJson()))
    await harness.service.installFromVsixArchive(vsix, 'vsix')

    harness.service.setEnabled('acme.sample-language', false)
    expect(harness.service.state().installed[0]).toMatchObject({ enabled: false })
    expect(harness.service.state().activation.languages).toEqual([])
    expect(harness.service.state().activation.snippets).toEqual([])

    harness.service.setEnabled('acme.sample-language', true)
    expect(harness.service.state().activation.languages).toHaveLength(1)

    await harness.service.uninstall('acme.sample-language')
    expect(harness.database.extensions.list()).toEqual([])
    expect(existsSync(join(harness.extensionsRoot, 'acme.sample-language-1.0.0'))).toBe(false)
  })

  it('persists lifecycle state across a database reopen', async () => {
    const harness = makeHarness()
    const vsix = writeVsix(harness.directory, 'sample.vsix', buildVsix(packageJson()))
    await harness.service.installFromVsixArchive(vsix, 'vsix')
    harness.service.setEnabled('acme.sample-language', false)
    harness.database.close()
    const reopened = openDatabase(harness.dbPath)
    openDatabases.push(reopened)
    const restarted = new ExtensionService({ extensions: reopened.extensions, extensionConfiguration: reopened.extensionConfiguration, extensionsRoot: harness.extensionsRoot })
    expect(restarted.state().installed[0]).toMatchObject({ id: 'acme.sample-language', enabled: false })
    expect(restarted.state().activation.languages).toEqual([])
  })

  it('skips a configuration path that escapes the package and records why', async () => {
    const harness = makeHarness()
    const manifest = Buffer.from(JSON.stringify({
      name: 'escape',
      publisher: 'acme',
      version: '1.0.0',
      contributes: {
        languages: [{ id: 'escape', extensions: ['.esc'], configuration: '../../outside.json' }],
        snippets: [{ language: 'escape', path: './snippets/sample.json' }]
      }
    }), 'utf8')
    const vsix = writeVsix(harness.directory, 'escape.vsix', buildVsix(manifest))
    const extension = await harness.service.installFromVsixArchive(vsix, 'vsix')
    expect(extension.active.languages).toEqual(['escape'])
    const state = harness.service.state()
    expect(state.activation.languages[0]?.configuration).toBeNull()
    expect(state.activation.notes.join(' ')).toContain('leaves the extension directory')
  })
})

describe('ExtensionService — Open VSX search and registry install', () => {
  it('searches, installs, checks for updates and updates over HTTP, verifying SHA-256s', async () => {
    const vsix100 = buildVsix(packageJson())
    const vsix110 = buildVsix(packageJson({ version: '1.1.0' }))
    const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
    let base = ''
    const server = createServer((request, response) => {
      if (request.url?.startsWith('/api/-/search') === true) {
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({
          totalSize: 1,
          extensions: [{
            namespace: 'acme',
            name: 'sample-language',
            version: '1.0.0',
            displayName: 'Sample Language',
            description: 'From the registry',
            downloadCount: 42,
            categories: ['Programming Languages'],
            timestamp: '2026-10-01T00:00:00Z',
            files: { icon: '/api/acme/sample-language/1.0.0/file/icon.png' }
          }]
        }))
        return
      }
      // Latest-version metadata (no version segment) — what the update check reads.
      if (request.url === '/api/acme/sample-language') {
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({ version: '1.1.0' }))
        return
      }
      const versionMatch = /^\/api\/acme\/sample-language\/([A-Za-z0-9._+-]+)$/u.exec(request.url ?? '')
      if (versionMatch !== null) {
        response.setHeader('content-type', 'application/json')
        const bytes = versionMatch[1] === '1.1.0' ? vsix110 : vsix100
        response.end(JSON.stringify({
          namespace: 'acme',
          name: 'sample-language',
          version: versionMatch[1],
          displayName: 'Sample Language',
          description: 'From the registry',
          downloadCount: 42,
          averageRating: 4.5,
          reviewCount: 2,
          timestamp: '2026-10-01T00:00:00Z',
          categories: ['Programming Languages'],
          allVersions: { '1.0.0': `${base}/api/acme/sample-language/1.0.0`, '1.1.0': `${base}/api/acme/sample-language/1.1.0` },
          repository: 'https://example.com/sample-language',
          files: {
            download: `${base}/packages/sample-${versionMatch[1]}.vsix`,
            sha256: sha(bytes),
            readme: '/documentation/README.md',
            changelog: '/documentation/CHANGELOG.md',
            license: '/documentation/LICENSE'
          }
        }))
        return
      }
      if (request.url === '/documentation/README.md') {
        response.setHeader('content-type', 'text/markdown')
        response.end('# Sample Language\n\nReads a real registry README.')
        return
      }
      if (request.url === '/documentation/CHANGELOG.md') {
        response.setHeader('content-type', 'text/markdown')
        response.end('## 1.0.0\nInitial release.')
        return
      }
      if (request.url === '/documentation/LICENSE') {
        response.setHeader('content-type', 'text/plain')
        response.end('MIT')
        return
      }
      if (request.url === '/packages/sample-1.0.0.vsix') {
        response.setHeader('content-type', 'application/octet-stream')
        response.end(vsix100)
        return
      }
      if (request.url === '/packages/sample-1.1.0.vsix') {
        response.setHeader('content-type', 'application/octet-stream')
        response.end(vsix110)
        return
      }
      response.statusCode = 404
      response.end('not found')
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no address')
    base = `http://127.0.0.1:${address.port}`

    const harness = makeHarness()
    const registry = new ExtensionService({ extensions: harness.database.extensions, extensionConfiguration: harness.database.extensionConfiguration, extensionsRoot: harness.extensionsRoot, registryBaseUrl: base })
    const page = await registry.search({ query: 'sample', offset: 0, limit: 24, category: null, sortBy: 'relevance' })
    const results = page.results
    expect(results).toHaveLength(1)
    expect(page.total).toBeGreaterThanOrEqual(1)
    expect(results[0]).toMatchObject({
      namespace: 'acme',
      name: 'sample-language',
      version: '1.0.0',
      displayName: 'Sample Language',
      downloadCount: 42,
      categories: ['Programming Languages'],
      iconUrl: `${base}/api/acme/sample-language/1.0.0/file/icon.png`
    })
    expect(page).toMatchObject({ total: 1, offset: 0, limit: 24, hasMore: false, source: 'open-vsx' })

    const detail = await registry.catalogDetail({ namespace: 'acme', name: 'sample-language', version: '1.0.0' })
    expect(detail).toMatchObject({
      namespace: 'acme', name: 'sample-language', version: '1.0.0',
      publisherVerification: 'unavailable', source: 'open-vsx',
      averageRating: 4.5, reviewCount: 2, license: 'MIT',
      repositoryUrl: 'https://example.com/sample-language'
    })
    expect(detail.readme).toContain('Reads a real registry README.')
    expect(detail.versions).toEqual(['1.0.0', '1.1.0'])

    const review = await registry.reviewRegistryInstall('acme', 'sample-language', '1.0.0')
    expect(review).toMatchObject({
      namespace: 'acme', name: 'sample-language', version: '1.0.0',
      source: 'open-vsx', compatibility: 'compatible', permissions: []
    })
    expect(registry.state().installed).toHaveLength(0)
    const installed = await registry.installReviewed(review.token)
    expect(installed).toMatchObject({ source: 'open-vsx', id: 'acme.sample-language' })
    await expect(registry.installReviewed(review.token)).rejects.toMatchObject({ code: 'E-EXT-REVIEW' })
    expect(registry.state().activation.snippets).toHaveLength(1)

    // §25.2 Update: the registry reports 1.1.0. The legacy one-click path is
    // refused; the new flow stages the archive, reviews the update and keeps a
    // recoverable copy of 1.0.0 before anything is written.
    const updates = await registry.checkUpdates()
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({
      id: 'acme.sample-language',
      currentVersion: '1.0.0',
      latestVersion: '1.1.0',
      updateAvailable: true,
      reason: 'registry'
    })
    const oldDirectory = join(harness.extensionsRoot, 'acme.sample-language-1.0.0')
    expect(existsSync(oldDirectory)).toBe(true)
    await expect(registry.update('acme.sample-language')).rejects.toMatchObject({ code: 'E-EXT-UPDATE-REVIEW' })

    const updateReview = await registry.reviewRegistryUpdate('acme.sample-language')
    expect(updateReview).toMatchObject({
      operation: 'update',
      previousVersion: '1.0.0',
      version: '1.1.0',
      rollbackAvailable: true
    })
    // Nothing was installed by staging the review.
    expect(harness.database.extensions.list()[0]).toMatchObject({ version: '1.0.0' })
    expect(existsSync(oldDirectory)).toBe(true)

    // A corrupt staged archive fails the update and invokes the restore path; the
    // previous version must remain installed and usable.
    const reviewDir = readdirSync(harness.extensionsRoot, { withFileTypes: true })
      .find((entry) => entry.isDirectory() && entry.name.startsWith('.review-'))
    expect(reviewDir).toBeDefined()
    writeFileSync(join(harness.extensionsRoot, reviewDir!.name, 'package.vsix'), 'not a zip archive', 'utf8')
    await expect(registry.installReviewed(updateReview.token)).rejects.toMatchObject({ code: 'E-EXT-ARCHIVE' })
    expect(harness.database.extensions.list()[0]).toMatchObject({ version: '1.0.0' })
    expect(existsSync(oldDirectory)).toBe(true)

    const retryReview = await registry.reviewRegistryUpdate('acme.sample-language')
    const updated = await registry.installReviewed(retryReview.token)
    expect(updated).toMatchObject({ version: '1.1.0', source: 'open-vsx' })
    expect(harness.database.extensions.list()).toHaveLength(1)
    expect(harness.database.extensions.list()[0]).toMatchObject({ version: '1.1.0' })
    expect(existsSync(oldDirectory)).toBe(false)
    expect(existsSync(join(harness.extensionsRoot, 'acme.sample-language-1.1.0'))).toBe(true)
    expect((await registry.checkUpdates())[0]).toMatchObject({ updateAvailable: false })

    // Explicit rollback restores the previous package and database row.
    const rolledBack = await registry.rollbackUpdate('acme.sample-language')
    expect(rolledBack).toMatchObject({ version: '1.0.0', source: 'open-vsx' })
    expect(harness.database.extensions.list()[0]).toMatchObject({ version: '1.0.0' })
    expect(existsSync(oldDirectory)).toBe(true)
    expect(existsSync(join(harness.extensionsRoot, 'acme.sample-language-1.1.0'))).toBe(false)
    expect((await registry.checkUpdates())[0]).toMatchObject({ updateAvailable: true })
  })

  it('refuses a registry package whose checksum does not match', async () => {
    const vsix = buildVsix(packageJson())
    let base = ''
    const server = createServer((request, response) => {
      if (request.url === '/api/acme/sample-language/1.0.0') {
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({ files: { download: `${base}/pkg.vsix`, sha256: 'a'.repeat(64) } }))
        return
      }
      if (request.url === '/pkg.vsix') {
        response.end(vsix)
        return
      }
      response.statusCode = 404
      response.end()
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no address')
    base = `http://127.0.0.1:${address.port}`

    const harness = makeHarness()
    const registry = new ExtensionService({ extensions: harness.database.extensions, extensionConfiguration: harness.database.extensionConfiguration, extensionsRoot: harness.extensionsRoot, registryBaseUrl: base })
    await expect(registry.installFromRegistry('acme', 'sample-language', '1.0.0'))
      .rejects.toMatchObject({ code: 'E-EXT-REVIEW-REQUIRED' })
    expect(harness.database.extensions.list()).toEqual([])
    expect(existsSync(join(harness.extensionsRoot, 'acme.sample-language-1.0.0'))).toBe(false)
  })
})

describe('extension JSONC reader', () => {
  it('strips comments outside strings and keeps URLs intact', () => {
    const parsed = parseJsonc(`{
      // leading comment
      "url": "https://example.test/a//b",
      /* block */ "text": "not /* a comment */ either"
    }`)
    expect(parsed).toEqual({ url: 'https://example.test/a//b', text: 'not /* a comment */ either' })
  })

  it('returns null for invalid JSON', () => {
    expect(parseJsonc('{ "a": 1, }')).toBeNull()
  })
})

describe('ExtensionService — contributed UI, configuration and secure assets', () => {
  const uiManifest = (): Buffer => Buffer.from(JSON.stringify({
    name: 'ui-fixture',
    publisher: 'acme',
    version: '1.0.0',
    displayName: 'UI Fixture',
    main: './extension.js',
    activationEvents: ['onView:acme.demo.tree', 'onCommand:acme.demo.refresh'],
    sxclaw: { tier: 1, permissions: ['commands', 'notifications', 'views', 'configuration'] },
    contributes: {
      viewsContainers: { activitybar: [{ id: 'demo', title: 'Demo', icon: 'media/icon.svg' }] },
      views: { demo: [{ id: 'acme.demo.tree', name: 'Demo Tree' }] },
      commands: [{ command: 'acme.demo.refresh', title: 'Refresh', category: 'Demo', icon: '$(refresh)' }],
      menus: { 'view/title': [{ command: 'acme.demo.refresh', when: 'view == acme.demo.tree', group: 'navigation' }] },
      configuration: {
        properties: {
          'ui-fixture.flag': { type: 'boolean', default: true, description: 'A flag.' },
          'ui-fixture.mode': { type: 'string', enum: ['a', 'b'], default: 'a' },
          'ui-fixture.count': { type: 'integer', default: 3, minimum: 1, maximum: 8 }
        }
      },
      keybindings: [{ command: 'acme.demo.refresh', key: 'ctrl+alt+r', when: 'view == acme.demo.tree' }]
    }
  }), 'utf8')

  const uiVsix = (manifest: Buffer = uiManifest()): Buffer => buildZip([
    { name: 'extension/package.json', data: manifest },
    { name: 'extension/extension.js', data: Buffer.from('exports.activate = () => {}\n', 'utf8') },
    { name: 'extension/media/icon.svg', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8') }
  ])

  it('parses the registry, exposes it in state and scopes configuration per user/workspace', async () => {
    const harness = makeHarness()
    const extension = await harness.service.installFromVsixArchive(writeVsix(harness.directory, 'ui.vsix', uiVsix()), 'vsix')
    expect(extension.id).toBe('acme.ui-fixture')
    expect(extension.status).toBe('verified-compatible')
    expect(extension.unsupported).toEqual([])
    expect(extension.active.views).toEqual(['acme.demo.tree'])
    expect(extension.active.commands).toEqual(['acme.demo.refresh'])
    expect(extension.active.configuration).toBe(3)
    expect(extension.active.keybindings).toBe(1)
    expect(extension.contributions.viewsContainers[0]).toMatchObject({ id: 'demo', title: 'Demo', icon: 'media/icon.svg' })
    expect(extension.contributions.activationEvents.sort()).toEqual(['onCommand:acme.demo.refresh', 'onView:acme.demo.tree'])
    expect(extension.permissions.declared).toEqual(['commands', 'notifications', 'views', 'configuration'])
    expect(extension.capabilities.supported).toEqual(expect.arrayContaining([
      'Uri.file',
      'workspace.fs.readFile',
      'window.createOutputChannel',
      'window.showQuickPick',
      'window.showInputBox',
      'window.registerWebviewViewProvider'
    ]))
    expect(extension.capabilities.unsupported).toEqual(expect.arrayContaining([
      'window.createWebviewPanel',
      'window.createTerminal'
    ]))
    expect(extension.capabilities.limitations.join(' ')).toMatch(/vm sandbox/u)

    // Declared defaults before any override.
    const defaults = harness.service.configuration('acme.ui-fixture', 'ws-1')
    expect(defaults.values).toEqual({
      'ui-fixture.flag': true,
      'ui-fixture.mode': 'a',
      'ui-fixture.count': 3
    })
    expect(defaults.workspace).toEqual({})

    const workspaceSet = harness.service.setConfiguration('acme.ui-fixture', 'ui-fixture.flag', false, 'ws-1')
    expect(workspaceSet.values['ui-fixture.flag']).toBe(false)
    expect(workspaceSet.workspace['ui-fixture.flag']).toBe(false)
    expect(harness.service.configuration('acme.ui-fixture', 'ws-2').values['ui-fixture.flag']).toBe(true)

    const userSet = harness.service.setConfiguration('acme.ui-fixture', 'ui-fixture.flag', true, null)
    expect(userSet.user['ui-fixture.flag']).toBe(true)
    expect(harness.service.configuration('acme.ui-fixture', 'ws-1').values['ui-fixture.flag']).toBe(false)

    const reset = harness.service.resetConfiguration('acme.ui-fixture', 'ui-fixture.flag', 'ws-1')
    expect(reset.workspace['ui-fixture.flag']).toBeUndefined()
    expect(reset.values['ui-fixture.flag']).toBe(true)
    expect(harness.database.extensionConfiguration.listForExtension('acme.ui-fixture')).toHaveLength(1)

    expect(() => harness.service.setConfiguration('acme.ui-fixture', 'ui-fixture.missing', true, null)).toThrow(/not declared/u)
    expect(() => harness.service.setConfiguration('acme.ui-fixture', 'ui-fixture.flag', 'yes', null)).toThrow(/does not match/u)
    expect(() => harness.service.setConfiguration('acme.ui-fixture', 'ui-fixture.mode', 'c', null)).toThrow(/does not match/u)
    expect(() => harness.service.setConfiguration('acme.ui-fixture', 'ui-fixture.count', 0, null)).toThrow(/does not match/u)
    expect(() => harness.service.setConfiguration('acme.ui-fixture', 'ui-fixture.count', 4.5, null)).toThrow(/does not match/u)

    // Approval + launch plan carry the registry and the merged snapshot.
    harness.service.setPermissions('acme.ui-fixture', ['commands', 'notifications', 'views', 'configuration'])
    const plan = await harness.service.hostLaunchPlan('acme.ui-fixture', 'ws-1')
    expect(plan.permissions).toEqual(['commands', 'notifications', 'views', 'configuration'])
    expect(plan.contributions.views.map((view) => view.id)).toEqual(['acme.demo.tree'])
    expect(plan.configuration.values['ui-fixture.flag']).toBe(true)
    expect(plan.source).toContain('exports.activate')
  })

  it('serves package icons only from inside the package and removes overrides on uninstall', async () => {
    const harness = makeHarness()
    await harness.service.installFromVsixArchive(writeVsix(harness.directory, 'ui.vsix', uiVsix()), 'vsix')
    const asset = await harness.service.readAsset('acme.ui-fixture', 'media/icon.svg')
    expect(asset.mime).toBe('image/svg+xml')
    expect(asset.dataUrl).toMatch(/^data:image\/svg\+xml;base64,/u)
    await expect(harness.service.readAsset('acme.ui-fixture', '../package.json')).rejects.toThrow(/package-relative|outside/u)
    await expect(harness.service.readAsset('acme.ui-fixture', 'extension.js')).rejects.toThrow(/Only PNG, SVG/u)

    harness.service.setConfiguration('acme.ui-fixture', 'ui-fixture.flag', false, null)
    expect(harness.database.extensionConfiguration.listForExtension('acme.ui-fixture')).toHaveLength(1)
    await harness.service.uninstall('acme.ui-fixture')
    expect(harness.database.extensionConfiguration.listForExtension('acme.ui-fixture')).toEqual([])
    expect(() => harness.service.configuration('acme.ui-fixture', null)).toThrow(/No installed extension/u)
  })

  it('marks a package partial when it declares an unsupported contribution, and disables the registry when disabled', async () => {
    const manifest = JSON.parse(uiManifest().toString('utf8')) as Record<string, unknown>
    const contributes = manifest['contributes'] as Record<string, unknown>
    contributes['debuggers'] = [{ type: 'node' }]
    const harness = makeHarness()
    const extension = await harness.service.installFromVsixArchive(
      writeVsix(harness.directory, 'partial.vsix', uiVsix(Buffer.from(JSON.stringify(manifest), 'utf8'))),
      'vsix'
    )
    expect(extension.compatibility).toBe('partial')
    expect(extension.status).toBe('partially-compatible')
    expect(extension.unsupported).toContain('debuggers')

    harness.service.setEnabled('acme.ui-fixture', false)
    const disabled = harness.service.state().installed[0]
    expect(disabled?.enabled).toBe(false)
    expect(disabled?.status).toBe('disabled')
    expect(disabled?.contributions.viewsContainers).toEqual([])
    expect(disabled?.active.views).toEqual([])
  })

  it('refuses a declarative package whose only contributions need Tier 1 code', async () => {
    const manifest = JSON.parse(uiManifest().toString('utf8')) as Record<string, unknown>
    delete manifest['main']
    delete manifest['sxclaw']
    delete manifest['activationEvents']
    const bytes = buildZip([
      { name: 'extension/package.json', data: Buffer.from(JSON.stringify(manifest), 'utf8') },
      { name: 'extension/media/icon.svg', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8') }
    ])
    const harness = makeHarness()
    await expect(
      harness.service.installFromVsixArchive(writeVsix(harness.directory, 'declarative.vsix', bytes), 'vsix')
    ).rejects.toBeInstanceOf(ExtensionError)
    expect(harness.database.extensions.list()).toEqual([])
  })
})

// Offline activation corpus. Each package gets an isolated registry, and the only
// permitted actions are parsing data and loading declarative contributions.
it.runIf(process.env.SXCLAW_VSIX_CORPUS)('activates publisher themes, snippets and grammars from a hashed local corpus',async()=>{
  const root=process.env.SXCLAW_VSIX_CORPUS!
  const entries=JSON.parse(readFileSync(join(root,'sample.json'),'utf8')) as Array<{id:string;version:string;sha256:string;kinds:string[]}>
  const rows=[]
  for(const entry of entries){
    expect(entry.id).toMatch(/^[a-z0-9_-]+\.[a-z0-9_.-]+$/)
    const file=join(root,entry.id+'.vsix')
    expect(createHash('sha256').update(readFileSync(file)).digest('hex')).toBe(entry.sha256)
    const {service,database}=makeHarness()
    try{
      const result=await service.installFromVsixArchive(file,'vsix')
      expect(result.id.toLowerCase()).toBe(entry.id)
      expect(result.version).toBe(entry.version)
      const active=service.state().activation
      const themes=active.themes.filter(item=>Object.keys(item.colors).length || item.tokenColors.length).length
      const snippets=active.snippets.filter(item=>item.prefixes.length).length
      let grammars=0
      const syntax: Array<{scopeName:string;content:string}> = []
      for(const g of active.grammars){
        const source=await service.readGrammar(result.id,g.scopeName)
        if(source.content.length>0)grammars++
        syntax.push({scopeName:g.scopeName,content:source.content})
      }
      // Only the sanitized, inert contributions cross into the renderer test.
      if (process.env.SXCLAW_VSIX_DATA) {
        writeFileSync(join(process.env.SXCLAW_VSIX_DATA,entry.id+'.json'),JSON.stringify({
          id: entry.id, version: entry.version, sha256: entry.sha256, syntax,
          themes:active.themes, snippets:active.snippets
        }))
      }
      rows.push({...entry,themes,snippets,grammars,usable:themes+snippets+grammars>0,notes:active.notes.slice(0,3)})
    }catch(error){
      if(!(error instanceof ExtensionError))throw error
      if(error.code==='E-EXT-VSCODE-API'){
        await service.installLocalRuntime(file,async copy=>{
          expect(createHash('sha256').update(readFileSync(copy)).digest('hex')).toBe(entry.sha256)
        })
        rows.push({...entry,usable:false,runtimeReviewed:true})
      }else rows.push({...entry,usable:false,error:error.code,reason:error.message.slice(0,160)})
    }finally{
      database.close()
      openDatabases.splice(openDatabases.indexOf(database),1)
    }
  }
  writeFileSync(join(root,'activation.json'),JSON.stringify(rows,null,2))
  const count=rows.filter(row=>row.usable).length
  console.log('Packages with active editor contributions',count,'of',entries.length)
  expect(count).toBeGreaterThanOrEqual(100)
  for(const row of rows){
    if(!('reason' in row))continue
    // The pinned HTML archive is intentionally comment-only upstream.
    expect(row.id+'@'+row.version).toBe('abusaidm.html-snippets@0.2.1')
    expect(row.reason).toContain('only contains comments')
  }
},600000)
