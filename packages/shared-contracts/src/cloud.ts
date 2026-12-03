/**
 * Cloud computers and device pairing (Milestones 39–43, Milestone 1).
 *
 * What this models is deliberately local and honest: a device IDENTITY (an Ed25519
 * keypair in the OS-backed secret store), a PAIRING state machine, and a CONNECTION
 * state that can only reach `connected` when a relay actually exists. There is no
 * relay service in this build, so `connect` fails with a typed, actionable error
 * rather than pretending to reach a remote computer.
 */

import { z } from 'zod'

export const cloudDeviceIdentitySchema = z.object({
  /** Stable random id for this installation. */
  deviceId: z.uuid(),
  label: z.string().trim().min(1).max(60),
  /** Ed25519 public key, PEM — the private half never leaves the secret store. */
  publicKey: z.string().min(40).max(4_000),
  /** Short, human-comparable digest of the public key (for verifying a pair). */
  fingerprint: z.string().min(8).max(64),
  createdAt: z.number().int().nonnegative()
}).strict()

export const cloudPairingStateSchema = z.enum(['unpaired', 'awaiting-peer', 'paired', 'revoked'])

export const cloudPairingSchema = z.object({
  state: cloudPairingStateSchema,
  /** Set while a code is outstanding (the code itself is never returned here). */
  expiresAt: z.number().int().nonnegative().nullable(),
  /** Label the user gave the peer when confirming. */
  peerLabel: z.string().max(60).nullable(),
  pairedAt: z.number().int().nonnegative().nullable()
}).strict()

export const cloudConnectionStateSchema = z.enum(['offline', 'connecting', 'connected', 'error'])

export const cloudConnectionSchema = z.object({
  state: cloudConnectionStateSchema,
  /** Why it is not usable; null unless state is `error`. */
  error: z.string().max(500).nullable(),
  connectedAt: z.number().int().nonnegative().nullable()
}).strict()

export const cloudStatusSchema = z.object({
  identity: cloudDeviceIdentitySchema.nullable(),
  pairing: cloudPairingSchema,
  connection: cloudConnectionSchema,
  /**
   * Whether a relay endpoint is configured for this build. Always false today: the
   * external cloud service does not exist, and the UI says so instead of offering a
   * control that cannot work.
   */
  relayConfigured: z.boolean()
}).strict()

/** A pairing code the user reads out to the other device. */
export const cloudPairingCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/u), expiresAt: z.number().int().positive() }).strict()

export const cloudPairConfirmSchema = z.object({
  code: z.string().regex(/^\d{6}$/u),
  peerLabel: z.string().trim().min(1).max(60)
}).strict()

export type CloudDeviceIdentity = z.infer<typeof cloudDeviceIdentitySchema>
export type CloudPairing = z.infer<typeof cloudPairingSchema>
export type CloudConnection = z.infer<typeof cloudConnectionSchema>
export type CloudStatus = z.infer<typeof cloudStatusSchema>
export type CloudPairingCode = z.infer<typeof cloudPairingCodeSchema>
export type CloudPairConfirm = z.infer<typeof cloudPairConfirmSchema>
