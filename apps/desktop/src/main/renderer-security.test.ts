import { describe, expect, it } from 'vitest'
import { allowedPreviewNavigation, externalBrowserLink, assertIpcSender, canRequestMicrophone, isRendererDocument, rendererDocumentUrl } from './renderer-security'

const expected = 'file:///C:/sxclaw/out/renderer/index.html'
const frame = { url: expected }
const sender = { isDestroyed: () => false, mainFrame: frame }

describe('renderer authority', () => {
  it('allows only the managed live main frame at the configured document', () => {
    expect(() => assertIpcSender(sender, frame, true, expected)).not.toThrow()
    expect(() => assertIpcSender(sender, frame, false, expected)).toThrow('E-IPC-SENDER')
    expect(() => assertIpcSender(sender, { url: expected }, true, expected)).toThrow('E-IPC-SENDER')
    expect(() => assertIpcSender(sender, null, true, expected)).toThrow('E-IPC-SENDER')
    expect(() => assertIpcSender({ ...sender, isDestroyed: () => true }, frame, true, expected)).toThrow('E-IPC-SENDER')
    expect(() => assertIpcSender(sender, frame, true, 'http://localhost:5173/')).toThrow('E-IPC-SENDER')
  })

  it('compares the exact document rather than accepting arbitrary file or loopback origins', () => {
    expect(isRendererDocument(`${expected}#code`, expected)).toBe(true)
    for (const url of ['file:///C:/private.txt', `${expected}?other=1`, 'data:text/html,test', 'about:blank', 'http://localhost:5173/extension', 'not a url']) {
      expect(isRendererDocument(url, expected)).toBe(false)
    }
    expect(rendererDocumentUrl({ url: 'http://localhost:5173' })).toBe('http://localhost:5173/')
    expect(rendererDocumentUrl({ file: '/tmp/space name/index.html' })).toContain('space%20name/index.html')
  })
})

describe('microphone eligibility before explicit consent', () => {
  const details = { isMainFrame: true, requestingUrl: expected }
  it('allows an audio-only request from the managed document', () => {
    expect(canRequestMicrophone(sender, true, expected, 'media', details, ['audio'])).toBe(true)
  })
  it('denies camera, unknown media, subframes, foreign pages, and unmanaged senders', () => {
    for (const media of [[], ['video'], ['audio', 'video'], ['unknown']]) {
      expect(canRequestMicrophone(sender, true, expected, 'media', details, media)).toBe(false)
    }
    expect(canRequestMicrophone(sender, false, expected, 'media', details, ['audio'])).toBe(false)
    expect(canRequestMicrophone(null, true, expected, 'media', details, ['audio'])).toBe(false)
    expect(canRequestMicrophone(sender, true, expected, 'media', { ...details, isMainFrame: false }, ['audio'])).toBe(false)
    expect(canRequestMicrophone(sender, true, expected, 'media', { isMainFrame: true }, ['audio'])).toBe(false)
    expect(canRequestMicrophone(sender, true, expected, 'media', { ...details, requestingUrl: 'https://example.com/' }, ['audio'])).toBe(false)
    expect(canRequestMicrophone(sender, true, expected, 'display-capture', details, ['audio'])).toBe(false)
  })
})

describe('desktop navigation', () => {
  it('keeps the site preview on the configured origin including the exact port', () => {
    const site = 'http://localhost:3000/'
    const frame = 'sxclaw-site-preview'
    expect(allowedPreviewNavigation(site + 'home', frame, '', site)).toBe(true)
    expect(allowedPreviewNavigation(site, frame, '', null)).toBe(false)
    expect(allowedPreviewNavigation('http://localhost:3001', frame, site, site)).toBe(false)
    expect(allowedPreviewNavigation('http://localhost:3001', '', site + 'path', site)).toBe(false)
  })
  it('allows loopback extension documents and restricts subsequent navigation', () => {
    const base = 'http://[::1]:3000'
    expect(allowedPreviewNavigation(base, '', 'about:blank')).toBe(true)
    expect(allowedPreviewNavigation(base + '/editor', '', base)).toBe(true)
    for (const url of ['file:///a', 'data:text/plain,a', 'http://other.test', 'http://localhost:1234', 'http://user@[::1]:3000']) {
      expect(allowedPreviewNavigation(url, '', base)).toBe(false)
    }
  })
  it('only opens valid HTTPS browser links without credentials', () => {
    expect(externalBrowserLink('https://sxclawai.com')).toBe('https://sxclawai.com/')
    for (const value of ['http://example.org', 'file:///a', 'https://me@example.org', 'https://example.org\n', 'https://']) {
      expect(externalBrowserLink(value)).toBeNull()
    }
  })
})
