import type { AndroidProfile } from '@openassist/shared-contracts'

export function batteryDelta(sample: AndroidProfile, base: AndroidProfile) {
  const current = sample.battery
  const prior = base.battery
  if (sample.serial !== base.serial || sample.packageName !== base.packageName ||
      current.uid === null || current.uid !== prior.uid || !current.epoch || current.epoch !== prior.epoch ||
      current.dischargeMs === null || prior.dischargeMs === null || current.dischargeMs < prior.dischargeMs ||
      current.usedMah === null || prior.usedMah === null || current.usedMah < prior.usedMah ||
      sample.capturedAt < base.capturedAt) return null
  return {mah:current.usedMah-prior.usedMah, ms:current.dischargeMs-prior.dischargeMs}
}
