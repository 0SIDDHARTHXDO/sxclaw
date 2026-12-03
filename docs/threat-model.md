# Initial threat model

## Protected assets

- Provider and integration credentials
- Local chats, memory, meetings, recordings, and workspace files
- Desktop input authority
- Scheduled and externally visible actions
- Update and skill supply chains

## Initial trust boundaries

1. Renderer is untrusted and unprivileged.
2. Preload exposes only fixed, validated methods.
3. Main owns OS integrations and persistence.
4. Model, web, email, channel, and skill outputs are untrusted data.
5. Future input injection is owned by Sentinel, never by a model process.

## Foundation controls

- `contextIsolation`, sandboxing, and disabled Node integration
- Deny-by-default web permissions
- Navigation and popup restrictions
- No generic IPC send/invoke API exposed to the renderer
- Zod validation around IPC envelopes
- No credentials implemented until OS-backed secure storage is available

## Required follow-up before action-capable tools

- Central action-risk policy and confirmation state machine
- Secret redaction and fixture-secret tests
- Authenticated local gateway transport
- Skill execution isolation
- Emergency abort and held-input cleanup
