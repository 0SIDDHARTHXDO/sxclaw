/**
 * Persistence ports for the cloud service.
 *
 * Kept in the contracts package (types only) so main can implement them over the
 * settings table and the OS-backed secret store, and the service can be tested with
 * in-memory versions without importing either.
 */
export interface CloudStore {
  get(key: string): unknown
  set(key: string, value: unknown): void
}

export interface CloudSecrets {
  get(reference: string): Promise<string | null>
  set(reference: string, value: string): Promise<void>
  delete(reference: string): Promise<void>
}
