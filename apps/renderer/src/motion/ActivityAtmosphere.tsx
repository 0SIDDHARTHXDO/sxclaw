import { useEffect, useState } from 'react'
import { useReducedMotion } from './useMotionMode'
import { canAnimateActivity, motionPreset, type MotionFamily } from './catalog'
import './activity-atmosphere.css'

/** One decorative boundary layer; no content blur, screen flashing or focus changes. */
export function ActivityAtmosphere({ active, family = 'tool', lowEffects = false }: { active: boolean; family?: MotionFamily; lowEffects?: boolean }): React.JSX.Element {
  const reduced = useReducedMotion()
  const [visible, setVisible] = useState(() => typeof document !== 'undefined' && !document.hidden)
  const [index, setIndex] = useState(0)
  const animate = canAnimateActivity({ active, visible, reduced, lowEffects })
  useEffect(() => {
    const observe = (): void => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', observe)
    return () => document.removeEventListener('visibilitychange', observe)
  }, [])
  useEffect(() => {
    if (!animate) return
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % 8), 90_000)
    return () => window.clearInterval(timer)
  }, [animate])
  const preset = motionPreset(family, index)
  return <span aria-hidden="true" className="activity-atmosphere" data-active={active && visible} data-animate={animate} data-variant={index} data-preset={preset.id}>
    {animate && <span key={preset.id} className="activity-atmosphere-accent" />}
  </span>
}
