/** WCAG 2.x relative luminance and contrast ratio for computed CSS colors. */

export interface Rgba {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

const clamp = (value: number): number => Math.min(255, Math.max(0, value))

export function parseCssColor(value: string): Rgba | null {
  const text = value.trim().toLowerCase()
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/u.exec(text)
  if (rgb !== null) {
    return {
      r: clamp(Number(rgb[1])),
      g: clamp(Number(rgb[2])),
      b: clamp(Number(rgb[3])),
      a: rgb[4] === undefined ? 1 : Math.min(1, Math.max(0, Number(rgb[4])))
    }
  }
  const hex = /^#([0-9a-f]{3,8})$/u.exec(text)
  if (hex !== null) {
    const digits = hex[1] ?? ''
    if (digits.length === 3 || digits.length === 4) {
      return {
        r: parseInt(`${digits[0]}${digits[0]}`, 16),
        g: parseInt(`${digits[1]}${digits[1]}`, 16),
        b: parseInt(`${digits[2]}${digits[2]}`, 16),
        a: digits.length === 4 ? parseInt(`${digits[3]}${digits[3]}`, 16) / 255 : 1
      }
    }
    if (digits.length === 6 || digits.length === 8) {
      return {
        r: parseInt(digits.slice(0, 2), 16),
        g: parseInt(digits.slice(2, 4), 16),
        b: parseInt(digits.slice(4, 6), 16),
        a: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1
      }
    }
  }
  return null
}

/** Composite a possibly translucent foreground over an opaque background. */
export function composite(foreground: Rgba, background: Rgba): Rgba {
  if (foreground.a >= 1) return foreground
  const alpha = foreground.a
  return {
    r: foreground.r * alpha + background.r * (1 - alpha),
    g: foreground.g * alpha + background.g * (1 - alpha),
    b: foreground.b * alpha + background.b * (1 - alpha),
    a: 1
  }
}

export function relativeLuminance(color: Rgba): number {
  const channel = (value: number): number => {
    const s = value / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
}

export function contrastRatio(foreground: Rgba, background: Rgba): number {
  const fg = composite(foreground, background)
  const l1 = relativeLuminance(fg)
  const l2 = relativeLuminance(background)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}
