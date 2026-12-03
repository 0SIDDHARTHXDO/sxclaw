import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { createPackageModuleReader } from './extension-package-modules'
import { createExtensionSandbox } from './extension-sandbox'

const roots: string[] = []
function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-package-modules-')); roots.push(root)
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), source)
  }
  return root
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

describe('packaged CommonJS modules', () => {
  it('loads nested modules, JSON, directory main/index, cycles and singleton exports in the same sandbox', async () => {
    const root = fixture({
      'lib/helper.js': `const vscode = require('vscode'); const config = require('../config.json'); exports.value = config.value; exports.register = fn => vscode.commands.registerCommand('modules.test', fn); exports.path = __dirname;`,
      'config.json': '\uFEFF{"value":42}',
      'folder/package.json': '{"main":"src/entry.cjs"}',
      'folder/src/entry.cjs': '\uFEFF#!/usr/bin/env node\nmodule.exports = this === exports ? 7 : -1',
      'index-folder/index.js': 'module.exports = 9',
      'cycle/a.js': `exports.name='a'; exports.other=require('./b').name;`,
      'cycle/b.js': `exports.name='b'; exports.other=require('./a').name;`,
      'singleton.js': 'module.exports = { count: 0 }'
    })
    const source = `const helper=require('./lib/helper'); const a=require('./cycle/a'); const singleton=require('./singleton'); singleton.count++; exports.activate=context=>context.subscriptions.push(helper.register(()=>JSON.stringify({value:helper.value, directory:require('./folder'), index:require('./index-folder'), cycle:a.other, singleton:require('./singleton.js').count, noProcess:typeof process, path:helper.path})));`
    const sandbox = createExtensionSandbox({ extensionId:'test.modules', filename:'extension.js', source, extensionRoot:root, permissions:['commands'], hooks:{
      loadModule:createPackageModuleReader(root), notification:()=>{}, status:()=>{}, log:()=>{}, readFile:async()=>''
    } })
    try {
      await sandbox.activate()
      expect(JSON.parse(await sandbox.invoke('modules.test', []) as string)).toEqual({ value:42, directory:7, index:9, cycle:'b', singleton:1, noProcess:'undefined', path:join(root,'lib') })
    } finally { await sandbox.deactivate() }
  })
  it('refuses package escapes, absolute paths, Node builtins and non-code files', () => {
    const root = fixture({ 'secret.txt':'private', 'native.node':'native' })
    const read = createPackageModuleReader(root)
    for (const specifier of ['../outside.js','../../outside','/absolute.js','C:/private.js','file:///private.js','node:fs','fs','child_process','some-dependency','./secret.txt','./native.node','./nested\\file.js']) {
      expect(() => read(specifier, 'extension.js'), specifier).toThrow()
    }
  })
  it('rejects junction escapes and self-recursive directory entry points', () => {
    const root=fixture({ 'loop/package.json':'{"main":"../loop"}' }); const outside=fixture({'entry.js':'module.exports=1'})
    symlinkSync(outside, join(root,'linked'), process.platform==='win32' ? 'junction':'dir')
    const read=createPackageModuleReader(root)
    expect(()=>read('./linked/entry','extension.js')).toThrow(/symlink/)
    // A package pointing at itself uses its index fallback without recursing.
    expect(()=>read('./loop','extension.js')).toThrow(/Cannot find/)
  })
  it('rejects oversized files and bounds the cumulative graph', () => {
    const root=fixture({'huge.js':' '.repeat(2*1024*1024+1)})
    const read=createPackageModuleReader(root)
    expect(()=>read('./huge','extension.js')).toThrow(/2 MB/)
    for(let i=0;i<9;i++) writeFileSync(join(root,`${i}.js`),' '.repeat(2*1024*1024))
    for(let i=0;i<8;i++) read(`./${i}`,'extension.js')
    expect(()=>read('./8','extension.js')).toThrow(/16 MB/)
  })
  it('does not cache failed module evaluations and never leaks Node globals to dependencies', async () => {
    const root=fixture({'fails.js':`throw new Error('module error')`, 'restricted.js':`module.exports={process:typeof process, fs:()=>require('fs'), evaluation:()=>eval('1')}`})
    const sandbox=createExtensionSandbox({extensionId:'test.errors',filename:'extension.js',source:`const v=require('vscode');exports.activate=()=>v.commands.registerCommand('errors',()=>{let failures=0;for(let i=0;i<2;i++){try{require('./fails')}catch(e){failures++}}const r=require('./restricted');try{r.fs()}catch(e){failures++}try{r.evaluation()}catch(e){failures++}return JSON.stringify({failures,process:r.process})})`,permissions:['commands'],hooks:{loadModule:createPackageModuleReader(root),notification:()=>{},status:()=>{},log:()=>{},readFile:async()=>''}})
    try { await sandbox.activate(); expect(JSON.parse(await sandbox.invoke('errors',[]) as string)).toEqual({failures:4,process:'undefined'}) } finally { await sandbox.deactivate() }
  })
  it('canonicalizes the entry for cycles and isolates caches between extension hosts', async () => {
    const source = `exports.count=1; const helper=require('./helper'); exports.activate=()=>require('vscode').commands.registerCommand('count',()=>++helper.entry.count)`
    const root = fixture({ 'extension.js':source, 'helper.js':`exports.entry=require('./extension')` })
    const create = () => createExtensionSandbox({
      extensionId:'test.cycles', filename:'./out/../extension.js', source, permissions:['commands'],
      hooks:{loadModule:createPackageModuleReader(root),notification:()=>{},status:()=>{},log:()=>{},readFile:async()=>''}
    })
    const first=create(); const second=create()
    try {
      await first.activate(); await second.activate()
      expect(await first.invoke('count',[])).toBe(2)
      expect(await first.invoke('count',[])).toBe(3)
      expect(await second.invoke('count',[])).toBe(2)
    } finally { await first.deactivate(); await second.deactivate() }
  })
  it('bounds many small dependencies and rejects directory-main escapes', () => {
    const files: Record<string,string> = { 'escape/package.json':'{"main":"../../outside.js"}' }
    for (let i=0; i<257; i++) files[`${i}.js`]='module.exports=1'
    const root=fixture(files); const read=createPackageModuleReader(root)
    for (let i=0; i<256; i++) read(`./${i}`,'extension.js')
    expect(()=>read('./256','extension.js')).toThrow(/256-file/)
    expect(()=>createPackageModuleReader(root)('./escape','extension.js')).toThrow(/outside/)
  })
  it('keeps permissions enforced inside dependencies and reports malformed JSON', async () => {
    const root=fixture({ 'restricted.js':`module.exports=()=>require('vscode').commands.registerCommand('denied',()=>1)`, 'bad.json':'{not json}' })
    const options={extensionId:'test.denied',filename:'extension.js',permissions:[] as [],hooks:{loadModule:createPackageModuleReader(root),notification:()=>{},status:()=>{},log:()=>{},readFile:async()=>''}}
    const sandbox=createExtensionSandbox({...options,source:`exports.activate=()=>require('./restricted')()`})
    try { await expect(sandbox.activate()).rejects.toThrow(/commands/) } finally { await sandbox.deactivate() }
    expect(()=>createExtensionSandbox({...options,source:`require('./bad.json')`})).toThrow(/could not be loaded/)
    const empty=createExtensionSandbox({...options,source:'module.exports=null'})
    try { await expect(empty.activate()).rejects.toThrow(/activate/)} finally { await empty.deactivate() }
  })
})
