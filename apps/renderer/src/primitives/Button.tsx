// Button (PRD 13.2). Six variants across four sizes, with the shared 13.1 states:
// hover/pressed state layers, one focus ring, disabled via aria-disabled, a loading
// affordance that is a travelling 3-tick segment (never a spinner), and a success
// state that shows a check for 1.2 s then reverts. Motion is transform/opacity only.
// Icons are passed as nodes (Lucide, 13.23); an icon-only button belongs in 13.3.
import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { disabledProps, type ButtonSize } from './interaction'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-ghost' | 'link'

export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Disabled uses aria-disabled (13.1), so the button keeps focus for a tooltip. */
  disabled?: boolean
  /** In flight: shows the travelling 3-tick segment and sets aria-busy. */
  loading?: boolean
  /** Momentary success: shows a check for 1.2 s, then calls onSuccessEnd. */
  success?: boolean
  onSuccessEnd?: () => void
  leadingIcon?: React.ReactNode
  trailingIcon?: React.ReactNode
  /** Stretch to the container width (used in stacked dialog footers, rows). */
  block?: boolean
}

const SUCCESS_MS = 1200

export function Button({
  variant = 'secondary',
  size = 'm',
  disabled = false,
  loading = false,
  success = false,
  onSuccessEnd,
  leadingIcon,
  trailingIcon,
  block = false,
  className,
  children,
  type = 'button',
  onClick,
  ...rest
}: ButtonProps): React.JSX.Element {
  const [showCheck, setShowCheck] = useState(false)
  const endRef = useRef(onSuccessEnd)
  endRef.current = onSuccessEnd
  useEffect(() => {
    if (!success) return
    setShowCheck(true)
    const t = setTimeout(() => {
      setShowCheck(false)
      endRef.current?.()
    }, SUCCESS_MS)
    return () => clearTimeout(t)
  }, [success])

  const busy = loading || showCheck
  const cls = [
    'ap-btn',
    `ap-btn--${variant}`,
    `ap-btn--${size}`,
    block ? 'ap-btn--block' : '',
    showCheck ? 'is-success' : '',
    loading ? 'is-loading' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button
      type={type}
      className={cls}
      data-variant={variant}
      aria-busy={loading || undefined}
      onClick={(e) => {
        if (disabled || busy) {
          e.preventDefault()
          return
        }
        onClick?.(e)
      }}
      {...disabledProps(disabled)}
      {...rest}
    >
      {loading ? (
        <span className="ap-load-ticks" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : showCheck ? (
        <Check className="ap-btn-check" size={size === 's' ? 14 : 16} strokeWidth={2} aria-hidden="true" />
      ) : (
        <>
          {leadingIcon != null && <span className="ap-btn-icon">{leadingIcon}</span>}
          {children != null && <span className="ap-btn-label">{children}</span>}
          {trailingIcon != null && <span className="ap-btn-icon">{trailingIcon}</span>}
        </>
      )}
    </button>
  )
}
