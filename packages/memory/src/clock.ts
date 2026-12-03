export type NowFunction = () => number

export const systemClock: NowFunction = () => Date.now()

/**
 * Normalizes an injected clock to a storable epoch-millisecond integer. A clock that returns
 * something unusable (NaN, negative, unsafe) falls back to the real clock rather than writing a
 * bogus timestamp into a filename or a database row.
 */
export const currentTimestamp = (now: NowFunction): number => {
  const raw = now()
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return Date.now()
  const floored = Math.floor(raw)
  return Number.isSafeInteger(floored) && floored >= 0 ? floored : Date.now()
}

/** Clamps a filesystem timestamp (which can be fractional) to the contract's integer shape. */
export const normalizeTimestamp = (value: number): number => {
  if (!Number.isFinite(value)) return 0
  const floored = Math.floor(value)
  return Number.isSafeInteger(floored) && floored >= 0 ? floored : 0
}
