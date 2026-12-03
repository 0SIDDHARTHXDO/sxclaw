/** Native confirmation never trusts a renderer approval boolean. */
export async function confirmProjectRestore(input: {
  project: string
  current: () => string | null
  confirm: () => Promise<boolean>
}): Promise<void> {
  const before = input.current()
  if (before === null) throw new Error('Restore requires a trusted, live project window.')
  if (!await input.confirm()) throw new Error('Restore was not approved. No packages were requested.')
  if (input.current() !== before) throw new Error('Project, toolchain or workspace authorization changed during restore confirmation.')
}
