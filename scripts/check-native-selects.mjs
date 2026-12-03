import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse } from '@babel/parser'

// Use the already-installed Babel parser, not a regex: comments, string examples,
// option-as-data JSX, and unrelated application templates are not native controls.
export function nativeSelectSites(source, file = 'fixture.tsx') {
  const ast = parse(source, { sourceType: 'unambiguous', plugins: ['typescript', 'jsx'] })
  const sites = []
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'JSXOpeningElement' && node.name?.type === 'JSXIdentifier' && node.name.name === 'select') {
      sites.push({ file, line: node.loc.start.line, column: node.loc.start.column + 1, kind: 'jsx' })
    }
    if (node.type === 'CallExpression' && node.arguments?.[0]?.type === 'StringLiteral' && node.arguments[0].value === 'select') {
      const callee = node.callee
      const name = callee.type === 'Identifier' ? callee.name : callee.type === 'MemberExpression' && callee.property.type === 'Identifier' ? callee.property.name : ''
      if (['createElement', 'jsx', 'jsxs', 'jsxDEV'].includes(name)) sites.push({ file, line: node.loc.start.line, column: node.loc.start.column + 1, kind: name })
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === 'object') visit(value)
    }
  }
  visit(ast)
  return sites
}

export function inventoryNativeSelects(root) {
  const sites = []
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (/\.[cm]?[jt]sx?$/.test(entry.name) && !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
        sites.push(...nativeSelectSites(readFileSync(path, 'utf8'), relative(root, path).replaceAll('\\', '/')))
      }
    }
  }
  walk(root)
  return sites.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
}

const cli = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (cli) {
  const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '../apps/renderer/src'))
  const sites = inventoryNativeSelects(root)
  for (const site of sites) console.error(`${site.file}:${site.line}:${site.column} native select (${site.kind})`)
  if (sites.length) {
    console.error(`FAIL: ${sites.length} native select control(s) remain in ${new Set(sites.map((site) => site.file)).size} file(s).`)
    process.exitCode = 1
  } else console.log('PASS: renderer contains zero native select controls.')
}
