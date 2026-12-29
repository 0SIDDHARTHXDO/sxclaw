import { isDeepStrictEqual } from 'node:util'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'
import variant from '@jitl/quickjs-singlefile-cjs-release-sync'
import type { ExampleJob, ExampleResult } from './code-examples'

// Pure JS only. The guest has no host functions, module loader, files, process,
// browser or network. Each example starts in its own realm. Expected answers
// stay on the host. Do not interpolate model output into diagnostic messages.
const bootstrap = String.raw`
class URLSearchParams {
  constructor(input = '') {
    if (typeof input !== 'string') throw new TypeError()
    const decode = s => decodeURIComponent(s.replace(/\+/g,' '))
    this.items = input.replace(/^\?/,'').split('&').filter(Boolean).map(pair => {
      const i = pair.indexOf('=')
      return i < 0 ? [decode(pair),''] : [decode(pair.slice(0,i)),decode(pair.slice(i+1))]
    })
  }
  getAll(key) {return this.items.filter(([k])=>k===String(key)).map(([,v])=>v)}
  get(key) {return this.getAll(key)[0] ?? null}
  has(key) {return this.getAll(key).length > 0}
  [Symbol.iterator]() {return this.items[Symbol.iterator]()}
}
const module = {exports:{}}
const exports = module.exports
`

export async function evaluateExamples({spec,source}: ExampleJob): Promise<ExampleResult> {
  if (source.length>64_000 || spec.cases.length>256) throw Error('Example limit')
  const wasm = await newQuickJSWASMModuleFromVariant(variant)
  const result: ExampleResult = {passed:0, failed:[]}
  const deadline = performance.now()+2400
  // Capture JSON primitives only. Non-JSON values must not silently become null.
  for (const item of spec.cases) {
    if (performance.now()>deadline) throw Error('Example time budget exhausted')
    const runtime = wasm.newRuntime()
    runtime.setMemoryLimit(12*1024*1024)
    runtime.setMaxStackSize(384*1024)
    const end = Math.min(deadline,performance.now()+80)
    let interrupted = false
    runtime.setInterruptHandler(()=> (interrupted=performance.now()>end))
    const context = runtime.newContext()
    let reason = 'exception'
    try {
      const args = JSON.stringify(JSON.stringify(item.args))
      const target = spec.array
        ? 'Array.isArray(module.exports) && module.exports.length === '+spec.count+' && module.exports['+item.index+']'
        : 'module.exports'
      const program = bootstrap + '\n' + source + '\n;((fn, args) => {\n' + `
        if (typeof fn !== 'function') throw new TypeError()
        const value = fn(...args)
        return JSON.stringify([value,args], (_,v) => {
          if (typeof v==='number' && !Number.isFinite(v)) throw new TypeError()
          if (['undefined','function','symbol','bigint'].includes(typeof v)) throw new TypeError()
          if (v && typeof v==='object' && !Array.isArray(v) &&
              ![Object.prototype,null].includes(Object.getPrototypeOf(v))) throw new TypeError()
          return v
        })
      })(` + target + ', JSON.parse(' + args + '))'
      const run = context.evalCode(program, 'example.js', {type:'global'})
      if (run.error) {
        run.error.dispose()
        if (interrupted) reason='time limit'
      } else {
        try {
          if (context.typeof(run.value)==='string') {
            const text = context.getString(run.value)
            if (text.length<=128_000) {
              const pair:unknown = JSON.parse(text)
              if (Array.isArray(pair) && pair.length===2) {
                reason = !isDeepStrictEqual(pair[1],item.args) ? 'mutated input'
                  : !isDeepStrictEqual(pair[0],item.expected) ? 'wrong return value' : ''
              }
            }
          }
        } finally { run.value.dispose() }
      }
    } finally {
      context.dispose()
      runtime.dispose()
    }
    if (reason) result.failed.push({index:item.index,ordinal:item.ordinal,reason})
    else result.passed++
  }
  return result
}
