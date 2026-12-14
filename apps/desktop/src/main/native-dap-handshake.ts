import type { DapClient } from '@openassist/computer-use'

/** Native adapters may defer launch's response until configurationDone. */
export async function configureNativeDap(input: {
  readonly initializedTimeout?: number
  readonly launchTimeout?: number
  readonly client: DapClient
  readonly launch: Record<string, unknown>
  readonly supportsConfigurationDone: boolean
  readonly applyBreakpoints: () => Promise<void>
  readonly assertOwned: () => void
}): Promise<void> {
  // Visual Studio cold start can outlast a normal DAP request. Extend
  // only launch and its initialized event, never step or disconnect.
  const request = input.launchTimeout === undefined
    ? input.client.launch(input.launch)
    : input.client.customRequest('launch', input.launch, input.launchTimeout)
  const launched = request.then(() => ({ ok: true as const }), (error: unknown) => ({ ok: false as const, error }))
  const rejectedLaunch = launched.then(async (result) => {
    if (!result.ok) throw result.error
    return await new Promise<never>(() => undefined)
  })
  await Promise.race([input.client.waitForInitialized(input.initializedTimeout ?? 20_000), rejectedLaunch])
  input.assertOwned()
  await input.applyBreakpoints()
  if (input.supportsConfigurationDone) await input.client.configurationDoneOrThrow()
  const result = await launched
  if (!result.ok) throw result.error
  input.assertOwned()
}
