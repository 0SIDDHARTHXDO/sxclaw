/**
 * OBSIDIAN→neutral identity guard: the application's own UI must not carry the
 * retired blue/indigo accent palette. Scans renderer styling sources for the
 * specific retired literals so a future edit cannot silently reintroduce them.
 *
 * NOT banned (functional, not decorative):
 *  - code syntax colors (Monaco rules in monaco-setup.ts keep token hues, minus
 *    the electric keyword blue);
 *  - semantic status colors (success/warning/danger/info) anywhere;
 *  - AI and information states now use neutral silver tokens;
 *  - third-party branding inside fetched marketplace content.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const RENDERER_SRC = join(import.meta.dirname)

const RETIRED_LITERALS: ReadonlyArray<readonly [string, string]> = [
  ['#A5B4FC', 'retired OBSIDIAN indigo primary'],
  ['#B5C1FF', 'retired indigo hover'],
  ['#252A3B', 'retired indigo subtle surface'],
  ['#7aa2ff', 'retired model-setup blue fallback'],
  ['#5b9bf0', 'retired electric keyword blue'],
  ['#6B91FF', 'retired workspace volt blue'],
  ['#9B91FF', 'retired new-chat gradient blue'],
  ['#7669ED', 'retired new-chat gradient blue'],
  ['#5E78E9', 'retired new-chat gradient blue'],
  ['rgba(165, 180, 252', 'retired indigo focus/accent rgba'],
  ['rgba(165,180,252', 'retired indigo focus/accent rgba'],
]

const EXCLUDED_FILES = /extension-theme|monaco-setup|CodeTerminalPanel|contrast-ratio/

function walk(dir: string, into: string[]): void {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) { walk(full, into); continue }
    if (!/\.(css|tsx?)$/u.test(entry)) continue
    if (EXCLUDED_FILES.test(full)) continue
    into.push(full)
  }
}

describe('neutral IDE identity guard', () => {
  it('keeps AI, information and every profile accent within the graphite palette', () => {
    const tokens = readFileSync(join(RENDERER_SRC, 'styles', 'tokens.css'), 'utf8')
    const styles = readFileSync(join(RENDERER_SRC, 'styles.css'), 'utf8')
    const colors = [...tokens.matchAll(/--(?:special|info):\s*(#[0-9a-f]{6})/gi), ...styles.matchAll(/--user(?:-2)?:\s*(#[0-9a-f]{6})/gi)]
    expect(colors.length).toBeGreaterThan(10)
    for (const match of colors) {
      const rgb = match[1]!.slice(1).match(/../g)!.map(value => parseInt(value, 16))
      expect(Math.max(...rgb) - Math.min(...rgb), match[1]).toBeLessThanOrEqual(24)
    }
  })
  it('renderer styling sources carry no retired blue/indigo accent literals', () => {
    const files: string[] = []
    walk(join(RENDERER_SRC, 'styles'), files)
    walk(join(RENDERER_SRC, 'primitives'), files)
    walk(join(RENDERER_SRC, 'components'), files)
    walk(join(RENDERER_SRC, 'command'), files)
    walk(join(RENDERER_SRC, 'workspaces'), files)
    files.push(join(RENDERER_SRC, 'styles.css'), join(RENDERER_SRC, 'accent.ts'))
    const offenders: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      for (const [literal, reason] of RETIRED_LITERALS) {
        if (text.toLowerCase().includes(literal.toLowerCase())) offenders.push(`${file}: ${literal} (${reason})`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('the interactive accent token is neutral grey, not a saturated hue', () => {
    const tokens = readFileSync(join(RENDERER_SRC, 'styles', 'tokens.css'), 'utf8')
    const primary = /--primary:\s*(#[0-9A-Fa-f]{6});/u.exec(tokens)?.[1]
    expect(primary, 'tokens.css must define a hex --primary').toBeTruthy()
    const hex = primary!.replace('#', '')
    const r = Number.parseInt(hex.slice(0, 2), 16)
    const g = Number.parseInt(hex.slice(2, 4), 16)
    const b = Number.parseInt(hex.slice(4, 6), 16)
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    // Neutral: channels sit close together (no saturated blue/violet cast).
    expect(max - min, `--primary #${hex} must be near-neutral`).toBeLessThanOrEqual(24)
  })
})
