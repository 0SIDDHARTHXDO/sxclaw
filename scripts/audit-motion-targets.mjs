// Audits motion/surfaces.ts targets against the real renderer markup.
// Reports every class token / data-attribute in a registry target that does not
// appear in any .tsx source (Monaco-internal classes are exempt).
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.env.SXCLAW_SRC ?? 'D:/NEWAP/apps/renderer/src'
const src = readFileSync(join(ROOT, 'motion/surfaces.ts'), 'utf8')
const re = /surface\('([a-z]+)', '([a-z0-9-]+)', '([a-z-]+)', '([^']+)', (\d+), '([A-Za-z]+)'(?:, '(keyframe|transition)')?(?:, '(static|opacity-only|none)')?\)/g

const rows = []
let m
while ((m = re.exec(src))) {
  rows.push({ id: `${m[1]}.${m[2]}`, trigger: m[3], target: m[4], dur: Number(m[5]), easing: m[6], kind: m[7] ?? 'keyframe', reduced: m[8] ?? 'opacity-only' })
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p, acc)
    else if (/\.(tsx|ts)$/.test(name) && !name.endsWith('.test.ts')) acc.push(p)
  }
  return acc
}
const corpus = walk(ROOT)
  .filter((f) => !f.endsWith('surfaces.ts') && !f.endsWith('motion-suite.css') && !f.endsWith('audit-motion-targets.mjs'))
  .map((f) => readFileSync(f, 'utf8')).join('\n')

const MONACO = ['monaco', 'suggest-widget', 'editor-hover', 'markdown-hover', 'folding', 'find-widget', 'margin-view-overlays']
const missing = []
for (const r of rows) {
  const classes = [...r.target.matchAll(/\.([a-z][a-z0-9-]*)/g)].map((x) => x[1])
  for (const c of classes) {
    if (MONACO.some((k) => c.startsWith(k) || c === k)) continue
    // Token must appear anywhere in app source (JSX literal, template string, querySelector)
    if (!new RegExp(`(?<![\\w-])${c}\\b`).test(corpus)) missing.push(`${r.id} -> .${c}`)
  }
  for (const a of [...r.target.matchAll(/(data-[a-z-]+)=/g)].map((x) => x[1])) {
    if (!corpus.includes(a)) missing.push(`${r.id} -> ${a} (attribute never set)`)
  }
  for (const a of [...r.target.matchAll(/\[aria-([a-z-]+)=/g)].map((x) => `aria-${x[1]}`)) {
    if (!corpus.includes(a)) missing.push(`${r.id} -> ${a} (aria attr never set)`)
  }
}
console.log(`parsed surfaces: ${rows.length}`)
console.log(`registry total declared: ${MOTION_SURFACES_LEN(src)}`)
console.log(`unverified targets: ${missing.length}`)
for (const x of missing) console.log('  ' + x)

function MOTION_SURFACES_LEN(s) {
  const counts = {}
  for (const mm of s.matchAll(/surface\('([a-z]+)'/g)) counts[mm[1]] = (counts[mm[1]] ?? 0) + 1
  return JSON.stringify(counts)
}
