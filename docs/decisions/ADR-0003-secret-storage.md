# ADR-0003: Provider secret storage

- Status: Accepted
- Date: 2026-09-09

## Decision

Provider credentials are encrypted with Electron `safeStorage` and persisted as
opaque encrypted files under the app user-data directory. SQLite stores only an
opaque `key_ref`; provider records and IPC responses never contain raw keys.

The store fails closed when OS-backed encryption is unavailable. There is no
plaintext fallback. Secret writes use same-directory temporary files followed
by atomic rename.

## Consequences

Cloud provider setup cannot be saved on a system where secure encryption is
unavailable. Ollama remains usable without an API key. Deleting a provider must
also delete its encrypted secret file.
