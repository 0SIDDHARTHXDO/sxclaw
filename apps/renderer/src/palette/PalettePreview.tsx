// Palette preview column (PRD §12.1). 280 px, surface.input, 12 px padding. Renders a title, a few
// meta lines, and a body (task outputs, a file's first lines, a setting's value, a command's help).
// Data-driven so the same column serves every result type; an empty state shows when there's nothing.
export interface PalettePreviewData {
  title: string
  /** Short meta lines (state, path, residency, current value, …). */
  meta?: readonly string[]
  /** Body text — file head, objective, command description. */
  body?: string
}

export interface PalettePreviewProps {
  data?: PalettePreviewData | null
}

export function PalettePreview({ data }: PalettePreviewProps): React.JSX.Element {
  if (data == null) {
    return (
      <div className="ap-palette-preview">
        <p className="ap-palette-preview-empty">No preview.</p>
      </div>
    )
  }
  return (
    <div className="ap-palette-preview">
      <p className="ap-palette-preview-title">{data.title}</p>
      {(data.meta ?? []).map((line, i) => (
        <p className="ap-palette-preview-meta" key={i}>{line}</p>
      ))}
      {data.body != null && data.body !== '' ? (
        <div className="ap-palette-preview-body">{data.body}</div>
      ) : null}
    </div>
  )
}
