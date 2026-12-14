import {isIP} from 'node:net'

// Only hand reviewed HTTPS domain links to the OS. Avoid logging
// or echoing the path, fragment or OAuth query in the permission dialog.
export function extensionLink(value: string): URL | null {
  if (value.length > 8192 || /[\u0000-\u0020\u007f\\]/u.test(value)) return null
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        isIP(host) || !host.includes('.') || !/^[a-z0-9.-]+$/u.test(host) ||
        /(?:^|\.)(?:localhost|internal|local|lan|home|arpa)$/u.test(host) ||
        host.split('.').some(label=>!label || label.startsWith('-') || label.endsWith('-'))) return null
    return url
  } catch { return null }
}
