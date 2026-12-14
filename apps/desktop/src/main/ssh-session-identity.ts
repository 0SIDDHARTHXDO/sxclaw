// Native picker paths stay in the main process. The terminal owns the
// endpoint object, including across reconnect. A new session gets a new
// object even when connecting to the same account.
const selectedKeys = new WeakMap<object, string>()

export function bindSshIdentity(endpoint: object, file: string) {
  selectedKeys.set(endpoint, file)
}

export function sshIdentityArgs(endpoint: object): string[] {
  const key = selectedKeys.get(endpoint)
  if (!key) {
    if ('chooseKey' in endpoint && endpoint.chooseKey) throw Error('Reconnect and select your SSH key again.')
    return []
  }
  return ['-o', 'IdentitiesOnly=yes', '-i', key]
}
