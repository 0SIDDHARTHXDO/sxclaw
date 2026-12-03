/// <reference types="electron-vite/node" />

/**
 * Typed `import.meta.env` for the Electron main process. electron-vite injects
 * variables prefixed `MAIN_VITE_` from `.env` at build time; declaring them here
 * keeps `index.ts` type-safe under strict/exactOptionalPropertyTypes.
 *
 * These are PUBLIC, client-safe values (project URL + publishable key). The
 * service_role / secret key is deliberately absent — it must never enter the app.
 */
interface ImportMetaEnv {
  readonly MAIN_VITE_SUPABASE_URL?: string
  readonly MAIN_VITE_SUPABASE_PUBLISHABLE_KEY?: string
  /** Public origin of the SXCLAW auth website (https), e.g. https://sidhuop.dpdns.org. */
  readonly MAIN_VITE_AUTH_SITE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
