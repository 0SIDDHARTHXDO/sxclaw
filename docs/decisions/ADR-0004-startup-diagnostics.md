# ADR-0004: Startup lifecycle and local diagnostics

- Status: Accepted
- Date: 2026-09-13

## Context

The production bundles built successfully, but an automated Electron launch could remain alive without exposing a BrowserWindow. Startup used fire-and-forget renderer navigation and had no durable evidence identifying whether database, memory, gateway, IPC, BrowserWindow, preload, or renderer loading failed.

## Decision

Electron main owns a small structured startup logger under the application user-data directory. It records bounded JSON Lines events for startup, renderer navigation, process loss, gateway start, and shutdown. It redacts credential-shaped keys and private filesystem roots, rotates locally, and never uploads data.

Main startup is an awaited bootstrap. Renderer navigation is awaited; failure is recorded and replaced with a static, script-free recovery view that keeps the failure visible without granting additional capability. Fatal initialization errors show a generic error dialog, write details only to the redacted local log, and exit non-zero rather than leaving an invisible process. The renderer remains sandboxed and receives no direct logging or filesystem capability.

Electron Playwright tests launch the production build with an isolated profile and treat visible `.app-shell`, validated preload API, clean console, and deterministic shutdown as the minimum runtime acceptance gate.

## Consequences

- Startup failures become diagnosable without telemetry or secret exposure.
- Logging failure cannot block application startup.
- Initialization order is explicit and asynchronous failures reach one terminal handler.
- Future packaging and updater tests can consume the same lifecycle evidence.
- General application logging and user-exportable diagnostics remain separate follow-up work.
