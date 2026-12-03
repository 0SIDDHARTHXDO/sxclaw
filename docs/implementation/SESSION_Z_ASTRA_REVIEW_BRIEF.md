# Session Z — critical architecture review brief

**2026-11-06 · Final security review; independent scope clean; external runtimes remain blocked.**
High-risk Marketplace, AI and repository decisions only. Not a compatibility or runtime claim.

## 1. Direct registry install bypass closed

**Locations:** `apps/desktop/src/main/extension-service.ts::installFromRegistry`;
`apps/renderer/src/code/CodeExtensionsPanel.tsx`; `apps/renderer/src/code/extensions-store.ts`;
`apps/renderer/src/code/CodeMarketplace.tsx`.

**Change:** the renderer no longer exposes a direct registry install action, and the service refuses
`installFromRegistry` with `E-EXT-REVIEW-REQUIRED` before any download/staging/write. The only supported
path remains `reviewRegistryInstall` → manifest/permission/contribution review → sender-bound single-use
`installReviewed`. Existing staged update/rollback and uninstall host cleanup were not weakened.

**Tests:** `extension-service.test.ts` (typed refusal, no row); `extension-marketplace.spec.ts`
(“extension discovery requires review; direct registry installation is refused”); converted
`extensions/textmate/tier1` journeys now use the complete review flow.

**Review questions:** Do we want to remove the now-refused IPC channel entirely in a later break, or
retain it as a typed guard? Should checksum presence be surfaced per version in search rows as well as
detail?

## 2. Trust facts are not synthesized into one badge

**Location:** `CodeMarketplace.tsx` trust grid.

Registry-supplied publisher identity, unavailable Open VSX verification, archive checksum presence,
compatibility review state, approved permission ratio and runtime activation are separate fields. No
generic verified mark is derived. This is not signature verification: Open VSX signature/public-key
assets are not validated as publisher identity.

**Tests/evidence:** live `ms-python` detail shows `verification: null`; Marketplace E2E asserts the
labels and “Not reviewed” state; baseline change explicitly approved.

## 3. AI has no silent provider fallback

**Location:** `apps/desktop/src/main/code-chat-service.ts`.

Exact `providerId/modelId` resolution remains the only route. A new regression proves a selected
adapter failure sends zero requests to a second verified provider, ends in `error`, and preserves the
interrupted assistant row. Custom endpoint/model E2E still proves the selected endpoint receives the
request. No fallback policy was added.

**Review question:** Should future fallback be modeled as an explicit user-configured chain, never an
implicit service behavior?

## 4. Existing source/webview boundaries unchanged

No AI direct-write path, no extension privilege expansion and no webview authority change were made.
Model output/repo/marketplace content remain untrusted; approval remains the write boundary. Multi-window
services and owner-scoped events remain intact.

## 5. Repository safety

Read-only recheck: unborn HEAD, zero refs/tracked/staged, 32-byte index, no lock; all 1,472 Session Y
hashes unchanged before Session Z. Final 1,472-file source freeze unchanged during the gate. No backup,
Git maintenance, staging, commit, push, SDK install, license acceptance or deployment occurred.
