// Generates the variant classes of the Motion Atelier from the catalog data.
// The @keyframes bodies above the marker are HAND-AUTHORED; this script only
// replaces only mechanical per-keyframe classes. Later hand-authored keyframes
// and component bindings must survive regeneration.
import { readFileSync, writeFileSync } from 'node:fs'

const MARKER = '/* ═══ Base classes: one per keyframe. Components reference THESE. ═══ */'
const cssPath = 'apps/renderer/src/styles/motion-atelier.css'
const catalogPath = 'apps/renderer/src/motion/atelier-catalog.ts'

const css = readFileSync(cssPath, 'utf8')
const catalog = readFileSync(catalogPath, 'utf8')
const names = [...catalog.matchAll(/kf\('([a-z0-9-]+)', '([a-z]+)', (\d+), '([^']+)'/gu)]
if (names.length < 140) throw new Error(`catalog parse found only ${names.length} keyframes`)

const tempo = [
  { suffix: 'xs', multiplier: 0.5 },
  { suffix: 's', multiplier: 0.75 },
  { suffix: 'l', multiplier: 1.35 },
  { suffix: 'xl', multiplier: 1.8 }
]
const loops = [
  { suffix: 'x2', count: 2 },
  { suffix: 'x3', count: 3 },
  { suffix: 'inf', count: 'infinite' }
]

if (!css.includes(MARKER)) throw new Error('Motion stylesheet marker is missing')
let out = css
const replaceClass = (name, body) => {
  const pattern = new RegExp(`^\\.${name} \\{[^}]*\\}`, 'gmu')
  const rule = `.${name} { ${body} }`
  if (!pattern.test(out)) throw new Error(`Missing generated class ${name}`)
  out = out.replace(pattern, rule)
}
for (const [, name, , durationMs, easing] of names) {
  if (!css.includes(`@keyframes ${name} `)) throw new Error(`Missing keyframe ${name}`)
  if (!Number.isFinite(Number(durationMs)) || Number(durationMs) <= 0) throw new Error(`Invalid duration: ${name}`)
  const seconds = (Number(durationMs) / 1000).toFixed(3)
  replaceClass(`atelier-${name}`, `animation: ${name} ${seconds}s ${easing} both;`)
  for (const t of tempo) replaceClass(`atelier-${name}-${t.suffix}`, `animation-duration: ${(Number(durationMs) * t.multiplier / 1000).toFixed(3)}s;`)
  for (const l of loops) replaceClass(`atelier-${name}-${l.suffix}`, `animation-iteration-count: ${l.count};`)
  replaceClass(`atelier-${name}-alt`, 'animation-direction: alternate;')
}

// A class with only animation-duration etc. must re-declare the NAME for the
// cascade to compose; longhand after shorthand does exactly that per element.
if (/NaN|undefined/.test(out)) throw new Error('Invalid generated motion values')
writeFileSync(cssPath, out)
const classes = names.length * (1 + tempo.length + loops.length + 1)
console.log(`atelier css written: ${names.length} keyframes, ${classes} concrete animation classes`)
