/**
 * Secure icon loading for contributed UI.
 *
 * Icons are package-relative paths. The main process re-validates the path against the
 * installed package and returns a data URL; this module caches the result per
 * extension+path so a rail with several icons does not re-read bytes on every render.
 * A failed icon resolves to null and the UI falls back to a built-in glyph.
 */

import { useEffect, useState } from 'react'

const cache = new Map<string, string | null>()
const pending = new Map<string, Promise<string | null>>()

const keyOf = (extensionId: string, path: string): string => `${extensionId}\u0000${path}`

export const loadExtensionAsset = async (extensionId: string, path: string): Promise<string | null> => {
  const key = keyOf(extensionId, path)
  if (cache.has(key)) return cache.get(key) ?? null
  const inFlight = pending.get(key)
  if (inFlight !== undefined) return await inFlight
  const request = (async (): Promise<string | null> => {
    try {
      const result = await window.desktopApi.extensions.readAsset({ id: extensionId, path })
      const value = result.ok ? result.data.dataUrl : null
      cache.set(key, value)
      return value
    } catch {
      cache.set(key, null)
      return null
    } finally {
      pending.delete(key)
    }
  })()
  pending.set(key, request)
  return await request
}

export const clearExtensionAssetCache = (extensionId?: string): void => {
  if (extensionId === undefined) {
    cache.clear()
    return
  }
  for (const key of [...cache.keys()]) {
    if (key.startsWith(`${extensionId}\u0000`)) cache.delete(key)
  }
}

export function useExtensionAsset(extensionId: string, path: string | null): string | null {
  const [source, setSource] = useState<string | null>(() => (path === null ? null : cache.get(keyOf(extensionId, path)) ?? null))
  useEffect(() => {
    if (path === null) {
      setSource(null)
      return
    }
    let active = true
    const cached = cache.get(keyOf(extensionId, path))
    if (cached !== undefined) {
      setSource(cached)
      return
    }
    void loadExtensionAsset(extensionId, path).then((value) => {
      if (active) setSource(value)
    })
    return () => { active = false }
  }, [extensionId, path])
  return source
}
