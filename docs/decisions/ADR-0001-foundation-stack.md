# ADR-0001: Foundation stack

- Status: Accepted
- Date: 2026-09-09

## Decision

Use Electron 44, React 19, TypeScript, Vite/electron-vite, Tailwind CSS,
Zustand, Zod runtime contracts, and npm workspaces for the initial desktop
foundation.

The renderer is unprivileged. It cannot import Electron or Node APIs. All
privileged operations cross a narrow `contextBridge` API and are validated in
both preload and main process code.

`OpenAssist Desktop` is the working product name. Package identifiers and final
branding remain changeable until release metadata is introduced.

## Rationale

This stack directly matches the master PRD, supports shared typed contracts,
and keeps the broad Node-based skills, gateway, SQLite, and native integration
requirements practical.

## Consequences

Native dependencies must be rebuilt for Electron's ABI. Future gateway,
Sentinel, Computer Use, and media workloads must run outside the renderer and
must not block the Electron main thread.
