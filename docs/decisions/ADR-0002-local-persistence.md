# ADR-0002: Local persistence ownership

- Status: Accepted
- Date: 2026-09-09

## Decision

Electron main owns SQLite through a dedicated `@openassist/database` package.
The renderer never imports the database package and does not persist durable app
state in `localStorage`.

SQLite uses WAL mode, foreign keys, numbered transactional migrations, and an
explicit settings repository. API credentials are excluded and will be stored
through the operating system secret-store abstraction in the provider phase.

## Consequences

All renderer persistence crosses narrow, Zod-validated IPC methods. Native
SQLite must be rebuilt for Electron's ABI before desktop runtime and packaging
validation.
