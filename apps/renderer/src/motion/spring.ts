// A tiny, dependency-free spring integrator matching the stiffness/damping/mass
// convention of the Motion library (PRD section 6.4), used to drive the Core and
// other spatial motion. Semi-implicit (symplectic) Euler: stable, and — crucially
// for motion principle 6.1.5 — interruptible and retargetable from the current
// value and velocity without queueing or jumps.
import { spring, type SpringSpec, type SpringToken } from './motion'

export interface SpringState {
  value: number
  velocity: number
}

const SETTLE_VALUE = 0.01
const SETTLE_VELOCITY = 0.05
// Cap the sub-step so a long frame (tab restored, GC pause) cannot explode the
// integrator; we substep instead. 1/240 s keeps stiff springs (strike: 1100) stable.
const MAX_SUB_DT = 1 / 240

/**
 * Advance a spring toward `target` by `dtSeconds`, returning the next state. Pure:
 * callers hold the state. Long frames are integrated in bounded sub-steps so a
 * stiff spring never overshoots into instability.
 */
export function stepSpring(
  state: SpringState,
  target: number,
  spec: SpringSpec,
  dtSeconds: number
): SpringState {
  const { stiffness, damping, mass } = spec
  let { value, velocity } = state
  let remaining = Math.max(0, dtSeconds)
  while (remaining > 0) {
    const dt = Math.min(remaining, MAX_SUB_DT)
    const springForce = -stiffness * (value - target)
    const dampingForce = -damping * velocity
    const accel = (springForce + dampingForce) / mass
    velocity += accel * dt
    value += velocity * dt
    remaining -= dt
  }
  return { value, velocity }
}

/** True once the spring is within resting tolerance of its target. */
export function isSettled(state: SpringState, target: number): boolean {
  return Math.abs(state.value - target) < SETTLE_VALUE && Math.abs(state.velocity) < SETTLE_VELOCITY
}

/**
 * A stateful spring value that can be retargeted at any time. `set(target)` never
 * resets velocity, so an in-flight animation is smoothly redirected (6.1.5).
 */
export class SpringValue {
  private state: SpringState
  private target: number
  private readonly spec: SpringSpec

  constructor(initial: number, token: SpringToken = 'smooth') {
    this.state = { value: initial, velocity: 0 }
    this.target = initial
    this.spec = spring[token]
  }

  get value(): number {
    return this.state.value
  }

  get velocity(): number {
    return this.state.velocity
  }

  /** Retarget without discarding current velocity (interruptible motion). */
  set(target: number): void {
    this.target = target
  }

  /** Jump immediately to a value with no motion (reduced-motion / catch-up). */
  jump(value: number): void {
    this.state = { value, velocity: 0 }
    this.target = value
  }

  /** Advance the clock. Returns true while still moving, false once settled. */
  tick(dtSeconds: number): boolean {
    if (isSettled(this.state, this.target)) {
      this.state = { value: this.target, velocity: 0 }
      return false
    }
    this.state = stepSpring(this.state, this.target, this.spec, dtSeconds)
    return true
  }
}
