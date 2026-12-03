// Class Index (PRD §11.5 left rail): a 200 px column of 30 px rows, one per capability class that
// has at least one installed skill, each showing the class glyph, its name, and an "enabled/installed"
// mono count (e.g. "7/9"). Clicking a row scrolls the Capability List to that class. Presentational.
import { CLASS_ICON } from './CapabilityRow'
import type { ClassIndexEntry, CapabilityClass } from './skillsModel'

export interface ClassIndexProps {
  entries: ClassIndexEntry[]
  activeClass?: CapabilityClass | null
  onSelectClass?: (c: CapabilityClass) => void
}

export function ClassIndex(props: ClassIndexProps): React.JSX.Element {
  const { entries, activeClass = null, onSelectClass } = props
  return (
    <nav className="ap-skills-index" aria-label="Capability classes">
      <div className="ap-skills-index-head">Classes</div>
      <div className="ap-skills-index-list">
        {entries.map((e) => {
          const Glyph = CLASS_ICON[e.className]
          return (
            <button
              key={e.className}
              type="button"
              className={`ap-skills-index-row${activeClass === e.className ? ' is-active' : ''}`}
              aria-current={activeClass === e.className ? 'true' : undefined}
              onClick={() => onSelectClass?.(e.className)}
            >
              <span className="ap-skills-index-glyph"><Glyph size={16} aria-hidden /></span>
              <span className="ap-skills-index-name">{e.label}</span>
              <span className="ap-skills-index-count" aria-label={`${e.enabled} enabled of ${e.installed} installed`}>{e.countLabel}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
