export async function copyText(text: string): Promise<void> {
  if (window.desktopApi?.app?.copyText) {
    if (!await window.desktopApi.app.copyText(text)) throw new Error('Could not copy this text.')
    return
  }
  await navigator.clipboard.writeText(text)
}
