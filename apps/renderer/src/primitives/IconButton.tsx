// Icon button (PRD 13.3). Square, icon-only, so `label` is mandatory and becomes the
// aria-label (and the tooltip name, 13.27). Sizes xs20/s24/m28/l32. Variants: Ghost
// (transparent, state layers on hover/press), Subtle (surface.input resting fill),
// Toggle (aria-pressed; the on state carries a surface.selected fill). An optional
// badge shows a count or a dot at the top-right. Shares the 13.1 focus ring/disabled.
import { disabledProps, type IconButtonSize } from './interaction'

export type IconButtonVariant = 'ghost' | 'subtle' | 'toggle'

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> {
  /** Accessible name — required because the button has no visible text. */
  label: string
  icon: React.ReactNode
  variant?: IconButtonVariant
  size?: IconButtonSize
  disabled?: boolean
  /** Toggle variant only: the pressed state (drives aria-pressed + selected fill). */
  pressed?: boolean
  /** A number renders a count pip; true renders a bare dot; nothing hides it. */
  badge?: number | boolean
}

const ICON_PX: Record<IconButtonSize, number> = { xs: 14, s: 16, m: 16, l: 18 }

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'm',
  disabled = false,
  pressed,
  badge,
  className,
  type = 'button',
  onClick,
  ...rest
}: IconButtonProps): React.JSX.Element {
  const isToggle = variant === 'toggle'
  const cls = [
    'ap-icon-btn',
    `ap-icon-btn--${variant}`,
    `ap-icon-btn--${size}`,
    isToggle && pressed ? 'is-on' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  const showBadge = badge === true || (typeof badge === 'number' && badge > 0)
  return (
    <button
      type={type}
      className={cls}
      aria-label={label}
      aria-pressed={isToggle ? Boolean(pressed) : undefined}
      style={{ ['--ap-icon-px' as string]: `${ICON_PX[size]}px` }}
      onClick={(e) => {
        if (disabled) {
          e.preventDefault()
          return
        }
        onClick?.(e)
      }}
      {...disabledProps(disabled)}
      {...rest}
    >
      <span className="ap-icon-btn-glyph" aria-hidden="true">
        {icon}
      </span>
      {showBadge && (
        <span className={`ap-icon-btn-badge${typeof badge === 'number' ? '' : ' ap-icon-btn-badge--dot'}`} aria-hidden="true">
          {typeof badge === 'number' ? (badge > 99 ? '99+' : badge) : null}
        </span>
      )}
    </button>
  )
}
