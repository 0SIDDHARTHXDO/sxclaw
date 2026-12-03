/**
 * Inlined binary assets (see the `wasmBase64` plugin in electron.vite.config.ts).
 *
 * This file has no top-level import/export on purpose: `declare module '*.wasm?base64'`
 * is only a wildcard declaration in script scope, not a module augmentation.
 */
declare module '*.wasm?base64' {
  const base64: string
  export default base64
}
