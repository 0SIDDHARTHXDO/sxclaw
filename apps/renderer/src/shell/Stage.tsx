// The Stage (PRD §8.6). The only region that changes between screens and the only one
// that carries State Light and the dot lattice. Three stacked layers inside the Stage
// region: the ambient light and the lattice sit behind, then a single scroll container
// holds the 12-column content grid. Route changes animate only the incoming content
// (T1); the Rail, Chrome and Spine never move. Renders directly into `.ap-shell-stage`.
export interface StageProps {
  /** Ambient State Light node (aperture <StateLight>), painted behind content (§3.4). */
  light?: React.ReactNode
  /** Dot-lattice node, painted above the light and behind content (§3). */
  lattice?: React.ReactNode
  /** T1 route-transition phase for the content layer. */
  transition?: 'entering' | 'leaving' | null
  /** Wrap children in the 12-column Stage grid (§8.2); off for full-bleed screens. */
  grid?: boolean
  /** Ref to the scroll container — Stage content is the only thing that scrolls here. */
  scrollRef?: React.Ref<HTMLDivElement>
  /** Accessible label for the scrolling content region. */
  'aria-label'?: string
  children?: React.ReactNode
  className?: string
  id?: string
}

export function Stage(props: StageProps): React.JSX.Element {
  const { light, lattice, grid = true, scrollRef, children, className, id } = props
  const transition = props.transition ?? null
  const ariaLabel = props['aria-label']
  const routeClass =
    'ap-stage-route' +
    (transition === 'entering' ? ' is-entering' : transition === 'leaving' ? ' is-leaving' : '')

  return (
    <>
      {light != null ? <div className="ap-stage-light" aria-hidden="true">{light}</div> : null}
      {lattice != null ? <div className="ap-stage-lattice" aria-hidden="true">{lattice}</div> : null}
      <div
        className={`ap-stage-scroll${className ? ` ${className}` : ''}`}
        id={id}
        ref={scrollRef}
        role="region"
        aria-label={ariaLabel}
        tabIndex={-1}
      >
        <div className={routeClass}>{grid ? <div className="ap-stage-grid">{children}</div> : children}</div>
      </div>
    </>
  )
}
