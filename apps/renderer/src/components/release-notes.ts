/** Both the website and older release scripts may prepend a display heading. */
export function releaseNoteItems(notes: string | undefined): string[] {
  const lines = (notes ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (/^SXCLAW\s+v?\d+(?:\.\d+)+(?:\s+for Windows(?:\s+(?:x64|arm64|x86))?)?$/i.test(lines[0] ?? '')) {
    lines.shift()
  }
  return lines.map(line => line.replace(/^[•*-]\s+/, ''))
}
