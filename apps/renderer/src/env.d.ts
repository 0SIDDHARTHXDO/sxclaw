/// <reference types="vite/client" />

import type { DesktopApi } from '@openassist/shared-contracts'

declare global {
  interface Window {
    readonly desktopApi: DesktopApi
  }
}

export {}
