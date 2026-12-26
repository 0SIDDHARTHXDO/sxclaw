import type { OpenAssistDatabase } from '@openassist/database'

// The same tokens are embedded in each isolated, click-through window.
export const operatorPalettes = [
  { name: 'crimson', accent: '#ff4652', start: '#ff8983', middle: '#f32536', end: '#b50726', dark: '#3a0711', border: '#ff858c' },
  { name: 'emerald', accent: '#18d795', start: '#95efc8', middle: '#17c98b', end: '#08765e', dark: '#062c21', border: '#7aefc1' },
  { name: 'sapphire', accent: '#4e8cff', start: '#abcfff', middle: '#4380ff', end: '#2446b8', dark: '#071936', border: '#8db8ff' },
  { name: 'royal-violet', accent: '#b67aff', start: '#e1bcff', middle: '#9d5cff', end: '#5827b8', dark: '#1d0a3a', border: '#d5a8ff' },
  { name: 'champagne', accent: '#efbf64', start: '#ffedbb', middle: '#e4aa43', end: '#99601d', dark: '#36210a', border: '#ffe1a1' },
  { name: 'lagoon', accent: '#2acbe4', start: '#a6f5ff', middle: '#13b6d7', end: '#006b91', dark: '#032b38', border: '#85e9fa' }
] as const

export const paletteStyles = operatorPalettes.map((p, index) => `
${index === 0 ? ':root,' : ''}body[data-palette="${p.name}"] {
  --cursor-accent:${p.accent};--cursor-soft:${p.accent}25;
  --cursor-start:${p.start};--cursor-middle:${p.middle};--cursor-end:${p.end};
  --cursor-dark:${p.dark};--cursor-border:${p.border};--cursor-paused:#ffb547
}`).join('\n')

const key = 'computer-use.last-palette'
type PaletteStore = Pick<OpenAssistDatabase['settings'], 'get' | 'set'>

// Single tasks recreate the overlay. Live tasks reuse it. Keep rotation outside
// the windows, and persist only the theme name so it survives an app restart.
export class OperatorPaletteCycle {
  #index = 0

  constructor(private readonly settings?: PaletteStore) {
    try {
      const last = settings?.get(key, { parse: (value: unknown) => typeof value === 'string' ? value : '' })
      this.#index = (operatorPalettes.findIndex(p => p.name === last) + 1) % operatorPalettes.length
    } catch { /* A cosmetic preference must never block the operator. */ }
  }

  get upcoming() {
    return operatorPalettes[this.#index]!.name
  }

  take() {
    const name = this.upcoming
    this.#index = (this.#index + 1) % operatorPalettes.length
    try { this.settings?.set(key, name) } catch { /* Continue rotating in memory. */ }
    return name
  }
}
