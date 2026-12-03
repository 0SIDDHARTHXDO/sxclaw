# SXCLAW — Next-Generation Desktop UI/UX PRD

Sep 27, 2026 · @7star323

## 0. Document control and how to use this PRD

This PRD is the single source of truth for SXCLAW UI/UX version 2, code name **Aperture**. Any implementer, human or AI model, builds exactly what it specifies, in the order given in section 16, without reinterpretation.

### 0.1 Document facts

| Field | Value |
| --- | --- |
| Product | SXCLAW, local-first AI computer agent for desktop |
| Document | UI/UX PRD v2.0, design language "Aperture" |
| Replaces | The current v1 interface (sidebar, chat thread, input box, endpoint form) |
| Platforms | Windows 10 22H2+ and 11, macOS 12+, Ubuntu 22.04+ and Fedora 39+ (X11 and Wayland) |
| Minimum window | 1180 x 720 logical px. Below this, the window refuses to shrink further. |
| Reference displays | 1366x768, 1440x900, 1920x1080, 2560x1440, 3440x1440 ultrawide, 5120x1440 super-ultrawide |
| Install size budget | Up to 2.0 GB total, of which the UI itself stays under 60 MB (see section 7) |
| Rendering | GPU-accelerated when available, automatic CPU fallback, three performance tiers (section 7) |
| Theme | Dark only in v2. A light theme is out of scope and MUST NOT be half-built. |

### 0.2 Words that carry force

- **MUST / MUST NOT**: mandatory. A build that violates it fails acceptance.
- **SHOULD / SHOULD NOT**: expected. Deviate only with a written reason in the pull request.
- **MAY**: optional. Build it only after every MUST in the same section is done.
- Numbers in this document are exact. "About" or "roughly" never appears next to a size, duration, or colour.

### 0.3 Twenty hard rules for whoever builds this

1. Never type a raw hex colour, pixel value, duration, easing curve, shadow, or z-index inside a component. Use a token from section 5 or 6. If a needed value is missing, add a token first, then use it.
2. Every component implements every state in its state table (section 13). At minimum: default, hover, focus-visible, pressed, disabled. Plus loading, error, selected, and dragging where listed.
3. Animate only `transform` and `opacity`. `filter: blur()` is allowed only on elements up to 480 x 480 px and only where this PRD names it. Never animate `width`, `height`, `top`, `left`, `margin`, `padding`, or `box-shadow`.
4. Layout changes (a panel opening, a list reordering) use FLIP: measure, apply the final layout, then animate the transform from old to new. The motion library's layout animation does this.
5. Only four gradients exist in the whole product: State Light, Composer Edge, the Core, and the Skeleton Sheen. Adding any other gradient is a defect.
6. Backdrop blur (glass) is allowed on exactly six surfaces, listed in section 5.9. Everything else is opaque.
7. Never show a generic spinner. Every wait uses a loading pattern from section 14.2.
8. Never replace the Core, Strike, State Light, Wake Ripple, or Custody Frame with something simpler "for now". Build the Tier C version from section 7 if time is short; it is still the specified design.
9. Use the exact product words from the glossary (0.5). Do not rename Task, Run, Step, Action, Workspace, or Capability.
10. Build in the milestone order of section 16.4. A milestone is done only when its acceptance checks in section 17 pass.
11. When a library default conflicts with this PRD, this PRD wins. Override the library's styles and timings.
12. Reduced motion is a separate mode, not "animations off". Follow section 6.11.
13. No emoji anywhere in the interface. No exclamation marks in copy.
14. All UI copy is sentence case, verb first for actions ("Approve and continue", not "OK").
15. Design and test at 1366 x 768 first, then scale up. Small screens break first.
16. Every list that can exceed 60 rows is virtualised.
17. Every interactive element is reachable and operable by keyboard, with a visible focus ring (section 13.1).
18. Colour never carries meaning alone. Every state also has a shape change, an icon change, or a text label.
19. The main thread never runs work longer than 8 ms during an animation. Parsing, indexing, diffing, and syntax highlighting run in workers (section 16).
20. If something in this PRD is technically hard, solve it. Do not downgrade the experience. Tier fallbacks in section 7 are the only allowed downgrades.

### 0.4 How to hand this PRD to a smaller AI model

A smaller model builds best when it gets one component or screen per request, plus the shared tokens every time. Use this prompt template for each request:

```text
You are implementing part of SXCLAW, a desktop app (Electron + React + TypeScript).
Source of truth: the attached PRD sections. Do not invent features, colours, sizes or timings.

Attached context (always include):
- Section 5 (design tokens) and the tokens.css file
- Section 6 (motion tokens) and the motion.ts file
- Section 13.1 (shared interaction rules)

Task: implement <COMPONENT OR SCREEN NAME> exactly as specified in section <N.N>.

Requirements:
1. One file per component in src/components/<Name>/<Name>.tsx plus <Name>.css.
2. Use only CSS variables from tokens.css and motion values from motion.ts.
3. Implement every state listed in the state table. Add a Storybook story for each state.
4. Use the Radix UI primitive named in the spec for accessibility behaviour.
5. Animate only transform and opacity unless the spec names blur.
6. Respect prefers-reduced-motion using the useMotionMode() hook (section 6.11).
7. After the code, list every PRD requirement you implemented as a checklist, and every one you could not.
```

Feed sections in the milestone order from 16.4. After each output, check it against the section's state table and the visual QA list in 17.2 before moving on.

### 0.5 Glossary

| Term | Meaning |
| --- | --- |
| Aperture | The name of the SXCLAW v2 design language. |
| Core | The signature instrument: a ring of 48 ticks around three aperture arcs. It shows agent state everywhere in the app. |
| Strike | The signature micro-animation that fires when SXCLAW commits a real action (click, keystroke, file write, command). |
| Strike Mark | Three short slanted strokes left behind on a timeline row after its action committed. |
| State Light | Ambient light at the top of the Stage whose colour follows the agent state. |
| Wake Ripple | A one-time wave through the background dot lattice when the agent becomes active. |
| Custody | Who is in control of the computer right now: nobody, the user, or SXCLAW. |
| Custody Frame | The coloured border and corner brackets that appear around the app window and the screen when SXCLAW controls the computer. |
| Custody Pill | The small always-on-top controller shown on screen while SXCLAW has custody. |
| Residency | Where data is processed: On-device, Cloud, Hybrid, or Offline. |
| Egress | Any byte that leaves the device. Always counted and shown. |
| Workspace | An environment: folders, apps, context, permissions, defaults, and its own tasks. |
| Task | A user objective and everything attached to it: runs, files, outputs, approvals. |
| Run | One execution attempt of a task. A task can have several runs. |
| Step | One planned unit of work inside a run, such as "Collect invoices from Downloads". |
| Action | One atomic operation inside a step: a click, a keystroke, a file read, a tool call. |
| Checkpoint | A restorable snapshot taken after a step finishes. |
| Approval | A gate that pauses a run until the user approves, edits, or denies. |
| Capability | Anything the agent can do: a skill, a tool, an app integration. Grouped into Capability Classes. |
| Agent Profile | A saved agent configuration: instructions, default mode, allowed capabilities, model. |
| Mode | How much autonomy a task gets: Ask, Plan, Act, or Autopilot. |
| Rail | The left navigation column. |
| Top Chrome | The 44 px bar at the top of the window. |
| Stage | The central work area. |
| Inspector | The right-hand contextual panel. |
| Spine | The 28 px system status bar at the bottom of the window. |
| Composer | The surface where the user states a task. |
| Steer Bar | The Composer docked at the bottom of a live run, used to redirect the agent. |
| Mission Control | The layout the Task screen switches into while a run is live. |
| Scope Meter | The Composer's live estimate of how big a task is. |

### 0.6 Out of scope

- The marketing website, pricing pages, and mobile apps.
- The agent's reasoning logic. This PRD defines the UI and the events it consumes (section 16.3), not how the agent decides.
- A light theme. v2 is dark only.
- Multi-user collaboration. SXCLAW v2 is single-user.

## 1. Executive vision and principles

SXCLAW v2 is the visible operating layer between a person and their computer: you state an outcome, watch it happen with full custody, and stay in control of every action. The interface is an instrument panel for a capable machine, not a chat window.

### 1.1 Vision statement

Today, AI agents on the desktop look like chat apps that happen to click things. That hides the three things a user actually worries about: what the agent is doing, what it can touch, and where their data goes. SXCLAW v2 makes those three things the backbone of the interface.

- **What it is doing** is always shown by the Core, the Mission Control layout, and the Strike.
- **What it can touch** is always shown by Custody (the Custody Frame, the Custody Pill, the Spine).
- **Where data goes** is always shown by Residency (the residency glyph, stripes on every context item, the Egress counter).

The product promise, in one line of UI copy: "Tell SXCLAW what you want done."

### 1.2 The three moments that define the product

1. **The Ask.** The user opens SXCLAW with Ctrl+Space (Cmd+Space conflicts with Spotlight, so macOS uses Option+Space) from anywhere. The Composer is focused in under 120 ms. As they type, the Scope Meter estimates the task and the capabilities it will need, and the Core wakes. Pressing Enter turns the sentence into a Task.
2. **The Watch.** The Task screen morphs into Mission Control. A plan appears as a vertical Step Track. Each real action fires a Strike and leaves a Strike Mark. The Live Surface shows exactly what the agent sees. Anything sensitive stops at an Approval, lit amber, one keystroke away.
3. **The Hand-back.** The run completes, the Core seals into a closed ring, outputs settle into an Outputs tray, and custody returns to the user with a visible change of frame colour. The user can scrub the timeline, restore any checkpoint, or re-run.

### 1.3 Product principles

Each principle names what it forces the interface to do. If a design decision cannot be traced to a principle, remove it.

| # | Principle | What it forces in the UI |
| --- | --- | --- |
| P1 | **Custody is always visible.** At any moment a glance tells you who controls the computer. | Custody Frame on the window and screen, Custody Pill, custody segment in the Spine, custody glyph on the Core. Never hidden, even in collapsed layouts. |
| P2 | **Outcome over conversation.** A task is an objective with results, not a thread of messages. | Task header shows the objective and status, not a chat title. Messages are one tab in the Inspector, not the main surface. |
| P3 | **Simple stays simple, complex stays controllable.** | Progressive disclosure in three depths: Glance (one line), Inspect (a panel), Forensic (raw logs, JSON, screenshots). Every run element supports all three. |
| P4 | **Every action is announced, recorded, and reversible or approved.** | The plan appears before execution. Every action becomes a timeline row. Destructive actions need an approval or a checkpoint. |
| P5 | **Local by default, cloud by choice.** | Residency glyph on every model, file, and context item. Egress counter in the Spine. Cloud use is marked in violet and counted, never hidden. |
| P6 | **Speed is a feature.** | Input latency under 50 ms, palette open under 80 ms, screen switch under 150 ms. Budgets in section 15 and 7. |
| P7 | **Motion carries meaning.** | Every animation maps to a state change or a spatial relationship. Decorative loops are forbidden. |
| P8 | **Dense and calm.** | 13 px default body text, 32 px list rows, strict opacity hierarchy, one accent per region. |
| P9 | **The user can always interrupt.** | Esc twice always pauses the agent and hands control back to you; Ctrl+. (Cmd+. on macOS) always stops the run. The Custody Pill has Pause and Take over on screen at all times during control. |
| P10 | **Explain the why.** | Every step shows a one-line rationale. Every approval says why it is being asked. Every error says what happened, why, and what to do. |

### 1.4 User experience principles

These are rules for designers and engineers when a specific case is not covered elsewhere.

1. **One primary action per surface.** Only one filled Volt button is visible per region at a time.
2. **State by shape, colour, and word.** Every state uses at least two of the three. Colour alone never counts.
3. **Keyboard parity.** Anything clickable has a keyboard path. Anything frequent has a shortcut.
4. **Nothing moves under the pointer.** During a run, new timeline rows insert above the fold only if the user is scrolled to the live edge. Otherwise a "3 new actions" jump chip appears and nothing shifts.
5. **No surprise modals.** Modals appear only as a direct result of a user action or a blocking approval. Everything else is a toast or an Inspector update.
6. **Undo over confirm.** Reversible actions (archive, remove from context, rename) execute instantly with an Undo toast for 6 seconds. Only irreversible actions ask for confirmation.
7. **Show the source.** Anything the agent says it found links to the file, page, or screen region where it found it.
8. **Quiet when idle.** When nothing is running, nothing in the app animates. Zero CPU and GPU animation cost at rest.
9. **Respect the user's focus.** When SXCLAW is in the background, it never steals focus. It uses the Custody Pill and a system notification for approvals.
10. **Never lose work.** Composer drafts, Inspector state, scroll positions, and panel widths persist per workspace across restarts.

### 1.5 Personas

| Persona | Who | What they need from the UI |
| --- | --- | --- |
| The Operator | Knowledge worker who delegates repetitive computer work: reports, file organisation, form filling. | A composer that just works, clear approvals, trust that nothing leaves the device without saying so. |
| The Builder | Developer or power user who creates skills, automations, and agent profiles. | Keyboard-first control, forensic logs, capability configuration, model switching, raw JSON on demand. |
| The Guardian | Privacy-conscious user or IT admin evaluating whether SXCLAW is safe to run. | Residency on everything, permission history, Egress totals, audit export, denial states that hold. |

### 1.6 Success metrics for v2

| Metric | Target | How measured |
| --- | --- | --- |
| Time from first launch to first completed task | Under 90 seconds median | Local telemetry, opt-in only |
| "What is SXCLAW doing right now?" answered correctly in usability tests | 95% of participants within 2 seconds of looking | Moderated test, 12 participants |
| "Is my data leaving this computer?" answered correctly | 90% of participants within 3 seconds | Moderated test |
| Median time to respond to an approval | Under 5 seconds when app is focused | Opt-in telemetry |
| Frame time during a live run, Tier A hardware | p95 under 16.7 ms, p99 under 25 ms | Built-in frame monitor (section 7.6) |
| Command palette open to first paint | Under 80 ms p95 | Performance marks |
| Perceived quality rating vs v1 | Under 20% of testers say it looks like a template or generic AI app | Post-test survey |

## 2. Quality benchmarks and current UI problems

SXCLAW borrows qualities, never looks: the speed of the best keyboard tools, the custody clarity of flight instruments, and the review-before-apply discipline of the best coding agents. The v1 problems below come from the brief; the screenshot of v1 did not come through with this request, so the list must be checked against it before milestone M1.

### 2.1 Benchmark analysis

Use this table as a quality bar. The right-hand column is a hard boundary: crossing it is a defect.

| Benchmark | Why it feels elite | Quality SXCLAW takes | SXCLAW must not copy |
| --- | --- | --- | --- |
| Linear | Every interaction under 100 ms. Keyboard-first. Restrained colour. Consistent 32 px row rhythm. | Latency budgets, keyboard parity, strict row rhythm, opacity-based text hierarchy. | Its issue list layout, its sidebar visuals, its purple brand gradient. |
| Raycast | The command bar behaves like an OS layer: instant, typed actions, extensions as commands. | A palette that runs actions, not just navigates. Global hotkey summon. | Its floating window shape and its search bar styling. |
| Cursor, Windsurf | The agent works inside real artefacts. Diffs are reviewed before they apply. | Action review with before and after, accept or reject per change, checkpoints. | The VS Code layout, the editor-centric chrome, their chat panel. |
| Arc | Spaces feel like places, not filters. Each has an identity. | Workspaces as environments with their own tint, their own state, and a spatial switch. | Its vertical tab bar visuals and colour picker. |
| Figma | Canvas plus Inspector model. Presence of collaborators is ambient and clear. | The right Inspector pattern. The agent shown as a present collaborator with its own cursor. | Its toolbars, panels, and multiplayer cursor style. |
| Vercel dashboard | Build logs read as a story. Typographic precision. | Run timeline readability, grouped steps, collapsible log depth. | Its monochrome brand look and Geist typography. |
| OpenClaw | Personal agent, runs locally, many integrations. | Local-first trust and a capability model that scales. | Any of its interface or branding. |
| DaVinci Resolve, Logic Pro | Dense, dark, professional. Timelines you can scrub. Panels that resize with intent. | A scrubbable run timeline, panel resizing with snap points, dense but legible dark surfaces. | Skeuomorphic knobs, their colour schemes. |
| Glass cockpit avionics | State is read by shape, position, and colour at a glance under stress. Master caution is unmistakable. | The Core as an instrument. Custody and residency readable in under 2 seconds. Amber means "your attention", everywhere. | Literal aviation graphics, green-on-black displays. |

### 2.2 What "elite" means, as measurable rules

1. No interaction takes longer than 100 ms to show feedback. Feedback can be a pressed state; it does not need to be the result.
2. Text has at most four visible levels of emphasis on any screen: primary, secondary, tertiary, disabled.
3. Every region has one accent colour at most, and that colour means something.
4. Alignment holds to a 4 px grid everywhere. Icons align optically to text cap height.
5. Nothing flickers. No content pops in without a transition, and no transition runs when content was already visible.
6. Empty, loading, and error states are designed with the same care as the main state.
7. Motion is consistent: the same kind of change always uses the same token.

### 2.3 Current v1 problems

Each problem lists its consequence and the section that fixes it. Items marked (confirm) are inferred from the brief and must be verified against the v1 screenshot.

| # | Problem in v1 | Consequence for the user | Fixed in |
| --- | --- | --- | --- |
| 1 | Conventional sidebar, chat thread, input box layout (confirm). | SXCLAW reads as "another chat wrapper". The agent's computer abilities are invisible. | 8, 9, 10 |
| 2 | A task is a chat thread. | No place for plan, status, files, approvals, outputs, or checkpoints. Long runs become an unreadable scroll. | 10, 11.1 |
| 3 | Agent activity shown as text messages or a log (confirm). | Users cannot answer what is running, what is done, or what needs them. | 10 |
| 4 | No visible custody state for computer control. | Users do not know when the agent is controlling the mouse and keyboard. This is a trust failure. | 3.5, 11.2 |
| 5 | Local-first is not communicated. | The product's biggest advantage is invisible. Users assume data goes to the cloud. | 3.6 |
| 6 | Model choice is a custom endpoint form (confirm). | Switching models feels like configuring a server. No sense of speed, capability, or locality. | 11.6, 13.8 |
| 7 | Flat visual hierarchy: similar weight for all surfaces (confirm). | The eye has nowhere to land. Everything looks equally important. | 5.9 |
| 8 | No motion system. | State changes happen abruptly. The app feels static and cheap. | 6 |
| 9 | Generic controls: small buttons below the input (confirm). | Advanced options feel bolted on. Power is hidden. | 9.3 |
| 10 | No universal command palette. | Keyboard users cannot move fast. | 12 |
| 11 | Skills shown as app-store cards (confirm). | Does not scale past a few dozen. Feels like a marketplace, not agent abilities. | 11.5 |
| 12 | Empty, loading, error states are default or missing (confirm). | The product feels unfinished whenever something is not happening. | 14 |

### 2.4 The generation-gap test

Before sign-off, place a v1 screenshot and a v2 screenshot of the same moment side by side (idle home, live run, approval). A reviewer who has never seen SXCLAW must identify v2 as the newer product in under one second, and must be able to say who controls the computer in v2 and cannot in v1.

## 3. Design direction: the Aperture language

Aperture treats SXCLAW as a precision instrument that looks at and acts on your computer: a dark, engineered cockpit where one living instrument, the Core, tells you what the agent is doing. Six signature elements carry the identity; they are recognisable with the logo removed.

### 3.1 The concept in one paragraph

An aperture is the opening of a lens: it widens, narrows, focuses, and closes. SXCLAW's three aperture arcs are also the three marks of a claw, which ties the motif to the name. The interface borrows three visual devices from precision optics and instruments: **ticks** (measurement), **brackets** (framing and focus, like a viewfinder), and **arcs** (the aperture blades). Every signature element is built from these three devices, so the whole product feels drawn by one hand.

| Device | Where it appears |
| --- | --- |
| Ticks | The Core ring, segmented progress bars, the Scope Meter, the run timeline scrubber, the Spine's resource meters |
| Brackets | The Custody Frame, the focus target on the Live Surface, drop zones, the selected step in the Step Track, the command palette's active row |
| Arcs | The Core's aperture, the Strike, the Strike Reticle on screen, the Seal on completion |

### 3.2 Signature element 1: the Core

The Core is a circular instrument that shows agent state everywhere. It replaces every spinner, every "thinking..." label, and every status dot for agent state.

**Geometry at the 48 px reference size** (viewBox 0 0 48 48, centre 24,24; all other sizes scale from this):

| Part | Specification |
| --- | --- |
| Tick ring | 48 ticks, one every 7.5 degrees, starting at 12 o'clock, clockwise. Minor tick: from radius 19.5 to 22.5 (3 px long). Major tick at 0, 90, 180, 270 degrees: from radius 18.5 to 22.5 (4 px). Stroke 1.25 px, round caps. |
| Aperture arcs | 3 arcs, radius 12.5, each spanning 84 degrees, centred at -90, 30, and 150 degrees (top, lower right, lower left). Gap between arcs: 36 degrees. Stroke 2.25 px, round caps. |
| Pupil | Circle, radius 2.25, at centre. Hidden in Idle. |
| Custody ring | Optional outer circle at radius 23.5, stroke 1 px, with four 10-degree gaps at 45, 135, 225, 315 degrees. Visible only while SXCLAW has computer custody. |

**Size variants**

| Token | Size | Ticks | Arc stroke | Where used |
| --- | --- | --- | --- | --- |
| `core.xl` | 72 px | 48 | 3 px | Command Center Composer when idle, first-run screen |
| `core.l` | 48 px | 48 | 2.25 px | Composer in focus, Mission Control header |
| `core.m` | 28 px | 24 (every other tick) | 1.75 px | Top Chrome agent status, Custody Pill, approval dialog |
| `core.s` | 16 px | none; a 1 px circle at 20% opacity instead | 1.5 px | Task rows, Rail recent items, toasts, Spine |

Below 16 px the Core MUST NOT be drawn. Use the state dot from section 13.19 instead.

**The seven agent states**

The brief's six states map to seven because an error is a distinct outcome. Colours refer to tokens in section 5.2.

| State | Enters when | Ticks | Arcs | Pupil | Loop |
| --- | --- | --- | --- | --- | --- |
| Idle | Nothing running and Composer not focused | All at `core.tick.base` (neutral, 22% opacity) | Neutral at 55%, rotation 0, radius 12.5 | Hidden | None. Fully static. Zero animation cost. |
| Ready | Composer focused with 1 or more characters, or a task is queued | One clockwise wake sweep: each tick lights to volt-300 at 45%, 6.7 ms apart, 320 ms total | Rotate +15 degrees to volt-400, radius tightens to 11.5 via scale 0.92 | Scales in from 0 to 1, volt-300 | None after the sweep. Each keystroke nudges the arcs +1.5 degrees ("the Core listens"). |
| Thinking | Agent is planning or reasoning, no action executing | A travelling wave: 7 lit ticks with opacity profile 25, 45, 70, 100, 70, 45, 25% over a base of 18%, moving clockwise at 1 revolution per 1.8 s, iris-400 | Rotate continuously at 1 revolution per 3.2 s. Each arc's radius breathes plus or minus 0.75 px on a 1.6 s sine, phases 0, 120, 240 degrees. | iris-300, opacity 60 to 100% on a 1.6 s sine | Yes, until the state changes. |
| Executing | A run is performing actions | Progress dial: ticks from 12 o'clock to floor(progress x 48) filled volt-500 at 100%; the rest at 18%. The next tick (the head) pulses 40 to 100% on a 1.0 s sine. | Hold still, volt-400; drift at 1 revolution per 12 s between actions. Fire a Strike on every committed action. | volt-200, solid | Head pulse and drift only. |
| Waiting | The run is blocked on the user (approval, question, missing permission) | All ticks amber-400 at 40%, except a 5-tick gap at 12 o'clock (the aperture opens toward the approval). The two ticks bordering the gap breathe 50 to 100% on a 1.4 s sine. | Arcs rotate so the top gap is open, radius widens to 13.5, then hold | amber-300 | Gap breathing only. |
| Completed | The run finished successfully | Ticks fill clockwise from current progress to 48 over 480 ms in seal-400, then settle to seal-400 at 55% over 600 ms | Each arc extends from 84 to 120 degrees so the three meet into one closed circle: the **Seal**. 360 ms, `spring.smooth`. | seal-300, fades out over 600 ms | None. After 6 s with no interaction, cross-fades to Idle over 900 ms. |
| Error | The run failed or an action failed unrecoverably | The head tick and 2 ticks on each side turn red-400 at 100%; all others dim to 14% | Retract to radius 11, rotate -6 degrees, red-400 at 80%. One flinch: scale 1 to 0.94 to 1 with `spring.firm`. | Hidden | None. |

**Three supporting states** (not agent states, but the Core shows them):

- **Paused**: ticks freeze at current progress with all opacities halved. Arcs neutral-300. The pupil is replaced by two vertical bars, each 1.5 x 5 px, 2 px apart, text-secondary. No loop.
- **Stopped** (user cancelled): ticks drain counter-clockwise to zero over 420 ms in neutral-400. Arcs do not seal. Then Idle.
- **Offline** (selected model unreachable): every other tick hidden, arcs neutral at 35%, no pupil.

State transitions are specified frame by frame in section 6.8.

### 3.3 Signature element 2: the Strike

The Strike is the moment SXCLAW touches the real world. It fires on every `action.committed` event (click, key, type, scroll, drag, file write, file move, file delete, shell command, app launch, browser navigation, network send). It happens in three places at once, in sync.

1. **On the Core.** All three arcs translate outward radially by 2.5 px (at 48 px size, scale proportionally) and rotate +9 degrees, driven by `spring.strike` (stiffness 1100, damping 24, mass 0.7). The spring target returns to rest after 90 ms, so the arcs snap out and settle back. Total visible duration: 260 ms. The head tick flashes to white at 90% opacity and decays to its state colour over 260 ms with `ease.exit`.
2. **On the timeline.** The action's row draws a **Strike Mark** at its left edge: three strokes, each 7 px long and 1.5 px thick, slanted 60 degrees (bottom-left to top-right), 3 px apart, volt-400. Each stroke draws in with `stroke-dashoffset` from 7 to 0 over 140 ms, staggered 35 ms. After 1.2 s the mark fades to text-tertiary at 60% and stays as a permanent record that the action touched the real system.
3. **On the screen** (when the action has screen coordinates). The Custody overlay draws a **Strike Reticle** at the point: three arcs at radius 22 px, 70 degrees each, collapse to radius 9 px while rotating +30 degrees and fading from 100% to 0% over 420 ms with `ease.enter`. A 3 px dot marks the exact point for 600 ms. For typing, the reticle is replaced by a 2 px volt line that draws left to right under the target field's bounds over 200 ms.

**Rules**

- Rate limit: one Strike per 160 ms per surface. Commits inside the window are counted, and the next Strike Mark shows a mono label such as "x3".
- Destructive or outbound actions (file delete, shell command with write effects, send message, submit form, purchase) Strike in amber-400 instead of volt, because they passed an approval.
- Read-only actions (file read, screenshot, page read, search) never Strike. They get a quiet dot on the timeline instead. This keeps the Strike meaningful: it only means "something changed".
- In reduced-motion mode the Strike becomes an instant colour flash of the Strike Mark with no movement (section 6.11).

### 3.4 Signature element 3: State Light

State Light is a soft ambient light at the top-left of the Stage whose colour follows the agent state. It makes the whole environment feel alive without anything moving.

- A `div.state-light` fills the Stage behind content, `pointer-events: none`, z-index `z.stateLight`.
- It contains six pre-rendered stacked layers, one per colour: neutral, volt, iris, amber, seal, red. Each layer is `radial-gradient(ellipse 70% 55% at 22% -8%, <colour> 0%, transparent 70%)` plus `radial-gradient(circle 420px at var(--core-x) var(--core-y), <colour at half the alpha> 0%, transparent 100%)`.
- Only the layers' `opacity` changes. Gradient values are never animated, so there is no repaint.

| Agent state | Layer | Colour alpha |
| --- | --- | --- |
| Idle | neutral | 0.035 |
| Ready | volt | 0.060 |
| Thinking | iris | 0.070 |
| Executing | volt | 0.080 |
| Waiting | amber | 0.060 |
| Completed | seal | 0.060, then decays to neutral over 4 s |
| Error | red | 0.050 |

Cross-fade between layers takes 900 ms with `ease.standard`. State Light exists only on the Stage. The Rail, Inspector, and Spine are opaque and never tinted. In performance Tier C, State Light is fixed at neutral.

### 3.5 Signature element 4: the Wake Ripple

The Stage background in the Command Center and Mission Control carries a faint dot lattice: a 24 px grid of 1.2 px dots at `rgba(164,178,220,0.045)`. List screens (Tasks, Files, Skills) do not show it; they use a clean surface.

The Wake Ripple fires when the agent wakes: Idle or Ready to Thinking, and the first Thinking to Executing in a run. It never loops and fires at most once per 10 s.

- A ring band 140 px wide expands from the Core's centre to the farthest Stage corner over 780 ms with `ease.enter`.
- Dots inside the band brighten to 16% opacity in the new state's colour. Band edges fall off softly (Gaussian, sigma 40 px).
- Tier A: a WebGL2 fragment shader on one Stage-sized canvas (section 7.3). Tier B: a pre-rendered bright lattice layer revealed with an animated `clip-path: circle()` plus a second inner circle layer to form the band. Tier C: no ripple; State Light only.

### 3.6 Signature element 5: Custody

Custody answers "who controls this computer right now" in under one second, using frame colour, frame shape, a pill, and words.

| Custody state | App window frame | Screen overlay (each controlled display) | Custody Pill | Spine segment |
| --- | --- | --- | --- | --- |
| Off (access disabled) | None | None | Hidden | Monitor glyph with slash, text-tertiary, "Computer off" |
| Permission required | None | None | Hidden | Monitor glyph with amber dot, "Needs permission" |
| Ready (granted, idle) | None | None | Hidden | Monitor glyph with volt-300 dot, "Ready" |
| Agent controlling | 2 px volt-500 inset line plus four corner brackets, 16 x 2 px, volt-400 | 3 px volt-500 border at 70% plus 28 px corner brackets | "SXCLAW has control" with Pause, Take over (Esc Esc) | Volt monitor glyph, "Agent control" |
| User controlling (took over mid-run) | 2 px text-primary at 60% plus white brackets | 3 px white border at 35% | "You have control" with Hand back (Ctrl+Enter) | White glyph, "You" |
| Paused | 2 px neutral-300 dashed (6 px dash, 4 px gap) | Dashed border, neutral | "Paused" with Resume, Stop | Neutral glyph with pause bars, "Paused" |
| Awaiting approval | 2 px amber-400, brackets breathe 50 to 100% on 1.4 s | Amber border | Expands to show the approval summary with Approve, Deny | Amber glyph, "Needs you" |
| Action completed (1.2 s transient when a control session ends) | Turns seal-400, then fades out over 600 ms | Same | Collapses away | Returns to Ready |
| Access denied | Red-400 corner brackets only for 1.2 s, then gone | None | "Access denied by the operating system" with Open settings | Red glyph, "Denied" |

**How the frame appears:** the four corner brackets scale from 0.6 to 1 anchored at their corners over 220 ms with `spring.snappy`. Then the 2 px edges draw from each corner toward the midpoints (scaleX or scaleY from 0 to 1, origin at the corner) over 280 ms with `ease.enter`. The frame "closes in" around the screen. Removal runs the same sequence in reverse at 0.66 times the duration.

**Agent cursor halo:** while SXCLAW moves the real cursor, the overlay draws a 28 px ring around it in volt-500 at 60%, with three 4 px aperture arcs inside. The halo follows with `spring.smooth` interpolation so it never jitters. The overlay window is excluded from the agent's own screen captures (section 7.7) so the agent never sees its own decorations.

### 3.7 Signature element 6: Residency

Residency shows where data is processed. It replaces generic green "secure" badges with a precise glyph and a running count.

**The residency glyph** (16 px icon grid, 1.5 px stroke, round joins):

| Residency | Drawing | Colour token |
| --- | --- | --- |
| On-device | 12 x 12 rounded square outline (radius 2) with a filled 5 x 5 square centred inside | `residency.local` (signal cyan) |
| Cloud | The same outline; the 5 x 5 filled square sits outside at the top-right, offset 5 px up and right, joined by a 1.5 px line | `residency.cloud` (iris violet) |
| Hybrid | Outline with both an inner filled square (cyan) and an outer one (violet) | Both |
| Offline | Dashed outline (2 px dash, 2 px gap) with the inner filled square | text-tertiary |
| Permission required | Outline with a 4 px amber dot at the top-right corner | `state.waiting` |

**Where it appears**

- Every model row, file chip, context item, and capability row carries residency: a 2 px left stripe on rows, or the 12 px glyph as the leading element on chips.
- The Spine shows the session's **Egress meter**: the glyph, then "0 B egress" in mono. Each time a request leaves the device, a 3 px dot travels 10 px right from the glyph and fades over 220 ms (the **Egress Tick**), and the byte count rolls up digit by digit (each changed digit slides up 8 px over 140 ms).
- Clicking the Egress meter opens the Privacy popover: bytes out by destination, each cloud call with time, model, and size, and a "Keep everything on-device" switch that forces local models only.

### 3.8 Material and lighting language

- **Surfaces are engineered, not glass.** Most surfaces are opaque with a 1 px hairline and a 1 px inner top highlight (`rgba(255,255,255,0.04)`), like machined panels catching an overhead light.
- **Light comes from above and slightly left.** Top edges are lighter, bottom shadows fall down. This is consistent on every elevated surface.
- **Depth recedes by darkness, not blur.** Inactive regions sit on darker surfaces. The focused region is one step lighter.
- **A film of grain.** A 128 x 128 px monochrome noise tile at 2% opacity overlays the base environment to prevent gradient banding on 8-bit displays. It is a static PNG under 8 KB and never animates.
- **Accent light is earned.** A soft volt glow (`glow.volt`) is allowed only on the focused Composer, the Core, and the primary button's focus state. Nothing else glows.

### 3.9 What Aperture is not

- Not glassmorphism: six glass surfaces in the whole app, listed in 5.9.
- Not neon: saturated colours cover under 3% of any screen's pixels at rest.
- Not cards everywhere: lists are rows on a surface, not floating cards.
- Not rounded-soft: the largest radius is 14 px, used on modals and the palette only.
- Not decorated: no particles, no animated backgrounds, no illustrations in empty states. Empty states use the Core and type.

## 4. Information architecture and navigation

The app is organised around one idea: a Workspace is the place you are in, Tasks are what you asked for, and Capabilities are what the agent can do. Navigation has five fixed regions (Top Chrome, Rail, Stage, Inspector, Spine) and nine destinations.

### 4.1 Object model

The UI renders these objects. Every screen is a view of one or more of them.

- **App** (global)
  - **Workspaces** (one active at a time)
    - **Tasks**, each with an objective, mode, status, and many **Runs**
      - **Runs**, each with a plan of **Steps**, a model, a start and end time
        - **Steps**, each with a rationale, status, and many **Actions**
          - **Actions**, each atomic: kind, target, input, result, residency, screenshot, timestamp
        - **Checkpoints** (after each step), **Approvals** (gates), **Outputs** (files, text, links)
    - **Files**: indexed folders and their index state
    - **Context**: pinned notes, facts, memories, instructions
    - **Automations**: a trigger plus a task template
    - **Permissions**: grants per capability and per app, computer access scope
    - **Defaults**: agent profile, model, mode
  - **Capabilities** (global library, enabled per workspace): skills, tools, integrations
  - **Agent Profiles** (global, assignable per workspace)
  - **Models and providers** (global, default per workspace)
  - **Egress log** (global, per session and all-time)
  - **Settings** (global)

### 4.2 Destinations in the Rail

The Rail has three groups. Group labels use `type.caps.xs`. The workspace group label shows the active workspace's name and tint dot.

| Order | Destination | Icon (section 13.23) | Shortcut | Badge | Scope | Purpose |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Command | `i-command` (aperture glyph) | Ctrl+1 | None | Workspace | Home. Start tasks, see what is running, resume. |
| 2 | Tasks | `i-tasks` | Ctrl+2 | Two counters: running (volt) and needs you (amber) | Workspace | All tasks and their history, filterable. History lives here as the "Done" and "All" views. |
| 3 | Computer | `i-computer` | Ctrl+3 | Custody dot in its state colour | Global | Computer access, custody, live screen, app permissions. |
| Group | WORKSPACE, name |  |  |  |  |  |
| 4 | Files | `i-files` | Ctrl+4 | Indexing tick bar when indexing | Workspace | Indexed folders, file browser, what the agent can read and write. |
| 5 | Context | `i-context` | Ctrl+5 | None | Workspace | Pinned notes, facts, instructions, memories the agent uses. |
| 6 | Automations | `i-automations` | Ctrl+6 | Count of failures in last 24 h (red) | Workspace | Scheduled and triggered tasks. |
| Group | CAPABILITIES |  |  |  |  |  |
| 7 | Skills | `i-skills` | Ctrl+7 | Update count (neutral) | Global, enabled per workspace | The capability library. |
| 8 | Agents | `i-agents` | Ctrl+8 | None | Global | Agent profiles. |
| 9 | Models | `i-models` | Ctrl+9 | Red dot if the default model is unreachable | Global | Providers, local runtimes, endpoints, defaults. |
| Bottom | Settings | `i-settings` | Ctrl+, | Update available dot | Global | Preferences, performance, privacy, keyboard, sound. |

Below the Capabilities group the expanded Rail shows **Recent**: the 5 most recently opened tasks, each with `core.s` in its state, title truncated with an ellipsis, and a relative time in mono. Running tasks always stay in Recent while running, even if older.

### 4.3 Top Chrome (44 px)

Left to right:

1. **Platform inset.** macOS: 76 px reserved for the traffic lights, vertically centred. Windows and Linux: 12 px padding.
2. **Workspace Switcher.** The active workspace's 8 px tint dot, name in `type.label.m`, and a chevron. Opens the Workspace Switcher (section 11.4). Shortcut Ctrl+Shift+W.
3. **Breadcrumb.** Section name, then item name, separated by a 12 px slash in text-tertiary. Each crumb is a button. Max width 420 px; the middle crumbs collapse to an ellipsis menu first.
4. **Flexible space.** The window drag region (`-webkit-app-region: drag`). Every interactive child sets `no-drag`.
5. **Search trigger.** Centred on the window, 360 px wide at 1440 px and wider, 280 px below. Reads "Search or run a command" with the Ctrl+K key hint at the right. Clicking it opens the Command Palette (section 12) anchored at the same position, so the field appears to grow into the palette.
6. **Agent status.** `core.m` plus a one-line status: "Idle", "Thinking: Planning 4 steps", "Running: Step 2 of 5", "Needs you: Approve sending email". Clicking jumps to the most urgent task. Width 220 px, text truncates.
7. **Inspector toggle.** 28 px icon button, Ctrl+Alt+I (Cmd+Option+I on macOS).
8. **Window controls** (Windows and Linux only). Custom minimise, maximise, close, 46 x 44 px each. Close hover: red-500 fill, white glyph. Others hover: `surface.hover`.

### 4.4 Spine (28 px)

The Spine is the system status bar. It is always visible. Segments are separated by 1 px `line.subtle` dividers with 12 px padding. Every segment is a button that opens a popover.

| Order | Segment | Shows | Opens |
| --- | --- | --- | --- |
| 1 | Workspace | Tint dot and name (hidden below 1440 px wide, since Top Chrome shows it) | Workspace Switcher |
| 2 | Residency and Egress | Residency glyph, "On-device" or "Hybrid", egress bytes this session | Privacy popover |
| 3 | Model | Provider glyph, model short name, latency p50 in mono, status dot | Model Selector |
| 4 | Computer | Custody glyph and word (section 3.6) | Computer popover with quick Pause and Revoke |
| 5 | Runs | "2 running, 1 needs you" with coloured counts | Runs popover listing live runs |
| (flex) |  |  |  |
| 6 | Resources | Three 12-tick micro bars labelled CPU, GPU, MEM. Updated once per second. Ticks fill in text-tertiary, turn amber above 85%. | Resource popover: SXCLAW's own usage, local model usage, performance tier |
| 7 | Notifications | Bell glyph with count | Notification Center |
| 8 | Version | Mono version string, update dot if available | Update popover |

### 4.5 Routes

The renderer uses an in-memory router. External deep links use the `sxclaw://` scheme and map one to one.

| Route | Screen | Notes |
| --- | --- | --- |
| `/command` | Command Center | Default route on launch |
| `/tasks?view=active,needs-you,scheduled,done,all,archived` | Tasks | View is a query parameter |
| `/tasks/:taskId` | Task. Mission Control layout if a run is live, Summary layout otherwise |  |
| `/tasks/:taskId/runs/:runId?at=:actionId` | Task at a specific run and moment | Opens the scrubber at that action |
| `/computer` | Computer |  |
| `/files?path=` | Files |  |
| `/context` | Context |  |
| `/automations`, `/automations/:id` | Automations |  |
| `/skills`, `/skills/:skillId` | Skills |  |
| `/agents`, `/agents/:profileId` | Agents |  |
| `/models`, `/models/:providerId/:modelId` | Models |  |
| `/settings/:section` | Settings | Sections in 11.9 |
| `/workspaces` | Workspace overview | Reachable from the switcher, not the Rail |

### 4.6 Rail behaviour

- **Expanded** width 232 px. **Collapsed** width 56 px. Toggle with Ctrl+B or the collapse button at the Rail's bottom.
- The Rail auto-collapses when the window is narrower than 1280 px and restores the user's choice when it is wider again.
- **Hover peek:** in collapsed mode, resting the pointer on the Rail for 350 ms expands it as an overlay (it floats over the Stage with `shadow.e3`; it does not push content). Leaving for 200 ms collapses it.
- In collapsed mode, each item shows a tooltip with its name and shortcut after 500 ms.
- Group labels fade out in collapsed mode and are replaced by 16 px wide 1 px dividers.
- The active item has a 2 px volt-400 indicator bar on its left edge, 16 px tall, plus `surface.selected` fill. When the active item changes, the indicator slides to the new item with `spring.snappy` (a shared layout element), never jumping.
- Right-click on any item or Recent task opens its context menu (section 13.15).
- Recent tasks can be dragged to reorder a "Pinned" subsection that appears above Recent once anything is pinned (max 8 pins).
- Keyboard: F6 moves focus between regions in the order Top Chrome, Rail, Stage, Inspector, Spine. Inside the Rail, Up and Down move between items, Enter opens, Right on a group label expands it, Left collapses it.

### 4.7 Inspector behaviour

- Right panel. Default width 360 px, resizable from 300 to 560 px by dragging its left edge. Snap points at 320, 360, 440 px. Width is saved per screen type.
- Toggle with Ctrl+Alt+I or the Top Chrome button. It slides in from the right (section 6.6).
- Its tabs depend on what is selected on the Stage:

| Selection | Inspector tabs |
| --- | --- |
| Nothing (Command Center) | Context, Workspace |
| A task (not running) | Overview, Outputs, Files, Messages, Log |
| A live run | Now, Approvals, Context, Messages, Log |
| A step or action | Detail, Input, Result, Screenshot, Raw |
| A file | Preview, Details, Used by |
| A skill | About, Permissions, Settings, Usage |
| A model | Details, Capabilities, Usage |

### 4.8 Progressive disclosure depths

Every object supports three depths. Designers must never put Forensic content at Glance depth.

| Object | Glance (in a row or header) | Inspect (Inspector or expanded row) | Forensic (Raw tab or "Show details") |
| --- | --- | --- | --- |
| Task | Title, state, progress, time, needs-you flag | Objective, plan, outputs, files, model, cost | Every run's JSON event log |
| Step | Title, state, duration | Rationale, actions list, checkpoint | Full prompt and response for the step, token counts |
| Action | Verb and target in one line, Strike Mark | Input, result, screenshot before and after | Raw tool call and response JSON, timings in ms |
| Model | Name, residency, status | Capabilities, context window, speed | Endpoint URL, headers (redacted), last 20 requests |
| Error | One sentence: what happened | Why and what to do, with actions | Stack trace, error code, request ID, copy button |

## 5. Design tokens

Every visual value in SXCLAW comes from the tokens below; components reference token names only. The complete `tokens.css` file at the end of this section is the implementation, and it must be copied verbatim.

### 5.1 Colour primitives

The neutral ramp ("Ink") is near-black with a navy undertone. Accent ramps are tuned so each 400 step reads clearly on Ink surfaces.

| Ramp | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Volt (electric blue) | #DCE6FF | #B7CBFF | #8FADFF | #6B91FF | #4C7DFF | #3A64E6 | #2C4DB8 | #1E3478 | #121F47 |
| Iris (violet) | #ECE7FF | #D3C8FF | #B6A5FF | #9A84FF | #7F66F5 | #6750D6 | #4E3BA8 | #2E2366 | #1B1540 |
| Signal (cyan) | #DDFAFC | #B5F3F7 | #7FE8F0 | #3FD8E6 | #1CBCCB | #1497A3 | #0F7680 | #0A4C53 | #062D31 |
| Amber (attention) | #FFF3D9 | #FFE3A8 | #FFD27A | #F5B94A | #E09A1F | #B87A12 | #8A5A0C | #4D3408 | #2B1D05 |
| Seal (complete) | #E1FBF2 | #BDF5E0 | #8AEDC9 | #52DDAB | #2BBF8A | #1F9A6F | #177553 | #0F4A36 | #08291E |
| Red (error) | #FFE4E5 | #FFC9CB | #FF9EA2 | #F7666D | #E5484F | #C4343B | #9A262C | #4F1417 | #2C0B0D |

**Ink (neutral) ramp**

| Token | Hex | Role |
| --- | --- | --- |
| ink.0 | #06070B | Base environment, behind everything |
| ink.25 | #090B11 | Top Chrome and Spine |
| ink.50 | #0C0F17 | Rail and Inspector |
| ink.75 | #0F131D | Stage |
| ink.100 | #131825 | Raised surfaces on the Stage: Composer, Step Track, table headers |
| ink.150 | #181E2D | Popovers, menus, dropdowns |
| ink.200 | #1D2435 | Modals, Command Palette |
| ink.300 | #262E42 | Strong borders, scrollbar thumbs on hover |
| neutral.100 | #E6E9F0 | Primary text |
| neutral.300 | #A3AABB | Secondary text |
| neutral.400 | #7B8296 | Tertiary text |
| neutral.600 | #4A5064 | Disabled text and icons |

**Workspace tints.** Each workspace picks one. The tint colours only the workspace dot, the Rail's workspace group label, and the neutral State Light layer (at 0.035 alpha), so switching workspace subtly changes the room's light.

| Tint | Hex |
| --- | --- |
| Slate | #8A94AD |
| Volt | #6B91FF |
| Iris | #9A84FF |
| Signal | #3FD8E6 |
| Seal | #52DDAB |
| Amber | #F5B94A |
| Coral | #F28B6B |
| Rose | #E57AA8 |

### 5.2 Semantic colour tokens

Components use these semantic names, never the primitives.

| Semantic token | Value | Meaning |
| --- | --- | --- |
| `text.primary` | neutral.100 | Titles, body, values. Contrast 15.2:1 on ink.75. |
| `text.secondary` | neutral.300 | Descriptions, inactive nav labels. 8.0:1. |
| `text.tertiary` | neutral.400 | Metadata, timestamps, placeholders. 4.8:1 (passes AA for body). |
| `text.disabled` | neutral.600 | Disabled only. Exempt from contrast rules. |
| `text.onAccent` | #FFFFFF | Text on volt.600 buttons. 5.2:1. |
| `text.link` | volt.300 | Inline links. Underline on hover. |
| `state.idle` | neutral.400 | Agent idle |
| `state.ready` | volt.400 | Agent ready |
| `state.thinking` | iris.400 | Agent thinking |
| `state.executing` | volt.500 | Agent executing |
| `state.waiting` | amber.400 | Needs the user. Amber always means "your attention". |
| `state.completed` | seal.400 | Finished successfully |
| `state.error` | red.400 | Failed |
| `state.paused` | neutral.300 | Paused |
| `residency.local` | signal.400 | On-device |
| `residency.cloud` | iris.400 | Leaves the device |
| `residency.offline` | neutral.400 | Offline |
| `custody.agent` | volt.500 | SXCLAW controls the computer |
| `custody.user` | neutral.100 | The user controls the computer |
| `action.primary.bg` | volt.600 | Primary button fill |
| `action.primary.bgPressed` | volt.700 | Primary button pressed |
| `action.danger.bg` | red.600 | Destructive confirm button |
| `focus.ring` | volt.400 | Focus outline |

### 5.3 Surfaces and lines

| Token | Value | Use |
| --- | --- | --- |
| `surface.base` | ink.0 | Window background |
| `surface.chrome` | ink.25 | Top Chrome, Spine |
| `surface.rail` | ink.50 | Rail |
| `surface.inspector` | ink.50 | Inspector |
| `surface.stage` | ink.75 | Stage |
| `surface.raised` | ink.100 | Composer, Step Track, sticky headers |
| `surface.elevated` | ink.150 | Menus, popovers, dropdowns |
| `surface.overlay` | ink.200 | Modals, palette (opaque fallback) |
| `surface.glass` | rgba(19,24,37,0.78) | Glass surfaces with backdrop blur |
| `surface.input` | #0A0D15 | Text inputs, code blocks, the Composer's text well |
| `surface.hover` | rgba(160,176,220,0.05) | Row and button hover overlay |
| `surface.pressed` | rgba(160,176,220,0.08) | Pressed overlay |
| `surface.selected` | rgba(107,145,255,0.10) | Selected row |
| `surface.selectedStrong` | rgba(107,145,255,0.16) | Selected and focused row |
| `surface.accentSubtle` | rgba(76,125,255,0.12) | Volt tinted areas |
| `surface.waitingSubtle` | rgba(245,185,74,0.10) | Approval cards |
| `surface.errorSubtle` | rgba(247,102,109,0.10) | Error panels |
| `surface.completedSubtle` | rgba(82,221,171,0.09) | Completion summaries |
| `line.subtle` | rgba(150,165,210,0.07) | Dividers inside a surface |
| `line.default` | rgba(150,165,210,0.11) | Surface borders, input borders |
| `line.strong` | rgba(150,165,210,0.18) | Hovered inputs, popover borders |
| `line.highlight` | rgba(255,255,255,0.04) | 1 px inner top edge on raised and elevated surfaces |
| `scrim` | rgba(4,5,8,0.62) | Behind modals and the palette |

### 5.4 Typography

**Families.** Bundled locally in the app; never loaded from the internet (local-first).

- Sans: **IBM Plex Sans** variable (weights 400 to 600). Fallback: `"Segoe UI Variable", "SF Pro Text", system-ui, sans-serif`.
- Mono: **JetBrains Mono** variable (weights 400 to 600). Fallback: `"Cascadia Mono", "SF Mono", ui-monospace, monospace`.
- Numbers in tables, timers, counters, and the Spine use `font-variant-numeric: tabular-nums`.
- Font smoothing: `-webkit-font-smoothing: antialiased` on macOS. Leave default on Windows (ClearType).

**Scale.** Sizes are in px at 100% UI zoom.

| Token | Size / line height | Weight | Tracking | Use |
| --- | --- | --- | --- | --- |
| `type.display.l` | 28 / 34 | 500 | -0.02em | Command Center greeting only. The largest type in the app. |
| `type.display.m` | 22 / 28 | 500 | -0.015em | Empty-state headline, first-run |
| `type.title.l` | 18 / 24 | 500 | -0.01em | Screen titles |
| `type.title.m` | 15 / 22 | 500 | -0.005em | Task title in headers, panel titles, dialog titles |
| `type.title.s` | 13 / 20 | 600 | 0 | Section headers inside panels |
| `type.body.l` | 14 / 22 | 400 | 0 | Composer text, reading content, agent messages |
| `type.body.m` | 13 / 20 | 400 | 0 | Default body, list rows |
| `type.body.s` | 12 / 18 | 400 | 0 | Secondary row lines, descriptions |
| `type.label.m` | 12.5 / 16 | 500 | 0.005em | Buttons, nav items, tabs |
| `type.label.s` | 11.5 / 14 | 500 | 0.01em | Chips, tags, badges |
| `type.caps.xs` | 10.5 / 12 | 600 | 0.08em, uppercase | Group labels, eyebrow labels |
| `type.mono.m` | 12.5 / 20 | 400 | 0 | Code, diffs, commands |
| `type.mono.s` | 11.5 / 16 | 400 | 0 | Timestamps, durations, IDs, file sizes |
| `type.mono.xs` | 10.5 / 14 | 500 | 0.02em | Spine values, Scope Meter numbers |

**Rules**

- Weight 600 is used only for `type.title.s` and `type.caps.xs`. Everything else is 400 or 500. Bold body text is forbidden; emphasis uses `text.primary` against `text.secondary`.
- Maximum line length for reading content: 72 characters (`max-width: 72ch`).
- Truncation: single-line with ellipsis in rows; full text in a tooltip after 600 ms hover.
- Paragraph spacing inside agent messages: 8 px.

### 5.5 Spacing and sizing

**Spacing scale** (4 px base):

| Token | px |
| --- | --- |
| `space.0` | 0 |
| `space.px` | 1 |
| `space.0_5` | 2 |
| `space.1` | 4 |
| `space.1_5` | 6 |
| `space.2` | 8 |
| `space.2_5` | 10 |
| `space.3` | 12 |
| `space.4` | 16 |
| `space.5` | 20 |
| `space.6` | 24 |
| `space.8` | 32 |
| `space.10` | 40 |
| `space.12` | 48 |
| `space.16` | 64 |
| `space.20` | 80 |

**Control sizes**

| Token | px | Use |
| --- | --- | --- |
| `control.xs` | 20 | Inline icon buttons inside rows |
| `control.s` | 24 | Chips, small buttons, tab pills |
| `control.m` | 28 | Default buttons, inputs, selects |
| `control.l` | 32 | Primary actions in dialogs, search inputs |
| `control.xl` | 40 | Composer send button, first-run buttons |

**Row heights** by density mode (Settings, Appearance, Density; default is Default):

| Row type | Compact | Default | Comfortable |
| --- | --- | --- | --- |
| Nav item | 28 | 30 | 34 |
| List row (one line) | 28 | 32 | 40 |
| List row (two lines) | 44 | 52 | 60 |
| Timeline action row | 26 | 30 | 36 |
| Table row | 28 | 32 | 40 |

**Layout constants**: Top Chrome 44, Spine 28, Rail 232 expanded and 56 collapsed, Inspector 360 default (300 to 560), Composer max width 760, reading column max width 720, minimum hit target 24 x 24.

### 5.6 Radius

| Token | px | Use |
| --- | --- | --- |
| `radius.0` | 0 | Full-bleed panels, the Stage |
| `radius.xs` | 3 | Inline code, tick bar ends, badges |
| `radius.s` | 5 | Buttons, inputs, chips, nav items |
| `radius.m` | 7 | Rows with hover fill, menus items, tooltips |
| `radius.l` | 10 | The Composer, cards on the Command Center, popovers |
| `radius.xl` | 14 | Modals, Command Palette |
| `radius.full` | 999 | Status pills and avatars only |

Nested radius rule: an inner element's radius equals the outer radius minus the padding between them, never less than `radius.xs`.

### 5.7 Borders and focus

- All borders are 1 px. On displays with device pixel ratio 2 or more, dividers inside dense tables use 0.5 px (`border-width: 0.5px`) for crispness.
- Focus: `outline: 2px solid var(--focus-ring); outline-offset: 2px;` on `:focus-visible` only. Inside dense lists, rows use an inset focus: `box-shadow: inset 0 0 0 2px var(--focus-ring)` with `outline: none`.
- Error input border: `state.error` at 70%. Waiting border: `state.waiting` at 60%.

### 5.8 Elevation, shadows, glow

| Token | Value | Use |
| --- | --- | --- |
| `shadow.e0` | none | Flat surfaces |
| `shadow.e1` | `inset 0 1px 0 rgba(255,255,255,0.04), 0 1px 2px rgba(0,0,0,0.35)` | Raised: Composer at rest, Step Track |
| `shadow.e2` | `inset 0 1px 0 rgba(255,255,255,0.045), 0 0 0 1px rgba(150,165,210,0.11), 0 6px 16px -6px rgba(0,0,0,0.55)` | Hovered cards, dragged rows |
| `shadow.e3` | `inset 0 1px 0 rgba(255,255,255,0.05), 0 0 0 1px rgba(150,165,210,0.16), 0 16px 36px -10px rgba(0,0,0,0.65), 0 4px 10px -4px rgba(0,0,0,0.4)` | Popovers, menus, Rail hover peek |
| `shadow.e4` | `inset 0 1px 0 rgba(255,255,255,0.06), 0 0 0 1px rgba(150,165,210,0.20), 0 32px 72px -16px rgba(0,0,0,0.75), 0 8px 20px -8px rgba(0,0,0,0.5)` | Modals, palette |
| `glow.volt` | `0 0 0 1px rgba(107,145,255,0.45), 0 0 28px -6px rgba(76,125,255,0.45)` | Focused Composer, Core halo, primary button focus |
| `glow.amber` | `0 0 0 1px rgba(245,185,74,0.45), 0 0 24px -6px rgba(245,185,74,0.35)` | The active approval card only |

Shadows are never animated. To show a shadow change, cross-fade a pseudo-element (`::after`) that carries the target shadow by animating its opacity.

### 5.9 Blur and glass

| Token | Value |
| --- | --- |
| `blur.s` | `blur(10px) saturate(130%)` |
| `blur.m` | `blur(18px) saturate(140%)` |
| `blur.l` | `blur(32px) saturate(150%)` |

Glass (`surface.glass` plus `backdrop-filter`) is allowed on exactly six surfaces:

1. Command Palette (`blur.l`)
2. Modal dialogs (`blur.l`)
3. Custody Pill (`blur.m`)
4. Toasts (`blur.m`)
5. Steer Bar in Mission Control (`blur.m`)
6. Context menus and popovers when they overlap the Live Surface (`blur.s`)

In performance Tiers B and C, glass is replaced by `surface.elevated` or `surface.overlay` at 97% opacity with no backdrop filter.

### 5.10 The ten material levels

| Level | Material | Fill | Border | Shadow | Glass |
| --- | --- | --- | --- | --- | --- |
| 1 | Base environment | `surface.base` plus 2% grain | none | none | no |
| 2 | Application chrome | `surface.chrome` | bottom or top `line.subtle` | none | no |
| 3 | Navigation | `surface.rail` | right `line.subtle` | none | no |
| 4 | Workspace (Stage) | `surface.stage` plus State Light and lattice | none | none | no |
| 5 | Elevated command (Composer) | `surface.raised` with `surface.input` well | `line.default`, focused: Composer Edge gradient | `shadow.e1`, focused: `glow.volt` | no |
| 6 | Agent activity (Step Track, timeline) | `surface.raised` | `line.subtle` | `shadow.e1` | no |
| 7 | Modal and overlay | `surface.glass` | via `shadow.e4` | `shadow.e4` | yes |
| 8 | Contextual floating (popovers, menus) | `surface.elevated` | via `shadow.e3` | `shadow.e3` | only over Live Surface |
| 9 | Tool execution (Live Surface, diff, terminal) | `surface.input` | `line.default` | none | no |
| 10 | System status (Spine, Custody Pill) | `surface.chrome`; Pill uses glass | `line.subtle` | Pill: `shadow.e3` | Pill only |

### 5.11 Z-index

| Token | Value |
| --- | --- |
| `z.base` | 0 |
| `z.stateLight` | 1 |
| `z.lattice` | 2 |
| `z.content` | 10 |
| `z.sticky` | 100 |
| `z.rail` | 200 |
| `z.inspector` | 210 |
| `z.railPeek` | 300 |
| `z.dropdown` | 1000 |
| `z.popover` | 1100 |
| `z.toast` | 1200 |
| `z.scrim` | 1300 |
| `z.modal` | 1310 |
| `z.palette` | 1400 |
| `z.custodyFrame` | 1500 |
| `z.tooltip` | 1600 |

### 5.12 Iconography tokens

| Icon size | Stroke (absolute) | Use |
| --- | --- | --- |
| 12 | 1.25 | Inside chips and badges |
| 14 | 1.4 | Inline with `type.body.s` |
| 16 | 1.5 | Default: nav, buttons, rows |
| 20 | 1.5 | Toolbar buttons, empty states |
| 24 | 1.75 | First-run and large empty states only |

One icon library only: **Lucide**, used with `absoluteStrokeWidth`. SXCLAW-specific glyphs (Core, residency, custody, Strike, capability classes) are drawn on Lucide's 24 px grid with the same stroke, round caps, and 2 px corner radius, and live in `src/icons/custom`. Icons use `currentColor`. Default icon colour is `text.secondary`; active is `text.primary`; state icons take their state colour.

### 5.13 tokens.css

```css
/* SXCLAW Aperture tokens. Copy verbatim. Components use only these variables. */
:root {
  /* Ink */
  --ink-0:#06070B; --ink-25:#090B11; --ink-50:#0C0F17; --ink-75:#0F131D;
  --ink-100:#131825; --ink-150:#181E2D; --ink-200:#1D2435; --ink-300:#262E42;
  --neutral-100:#E6E9F0; --neutral-300:#A3AABB; --neutral-400:#7B8296; --neutral-600:#4A5064;
  /* Accents */
  --volt-200:#B7CBFF; --volt-300:#8FADFF; --volt-400:#6B91FF; --volt-500:#4C7DFF;
  --volt-600:#3A64E6; --volt-700:#2C4DB8;
  --iris-300:#B6A5FF; --iris-400:#9A84FF; --iris-500:#7F66F5;
  --signal-300:#7FE8F0; --signal-400:#3FD8E6; --signal-500:#1CBCCB;
  --amber-300:#FFD27A; --amber-400:#F5B94A; --amber-500:#E09A1F;
  --seal-300:#8AEDC9; --seal-400:#52DDAB; --seal-500:#2BBF8A;
  --red-300:#FF9EA2; --red-400:#F7666D; --red-500:#E5484F; --red-600:#C4343B;

  /* Semantic text */
  --text-primary:var(--neutral-100); --text-secondary:var(--neutral-300);
  --text-tertiary:var(--neutral-400); --text-disabled:var(--neutral-600);
  --text-on-accent:#FFFFFF; --text-link:var(--volt-300);

  /* Agent state */
  --state-idle:var(--neutral-400); --state-ready:var(--volt-400);
  --state-thinking:var(--iris-400); --state-executing:var(--volt-500);
  --state-waiting:var(--amber-400); --state-completed:var(--seal-400);
  --state-error:var(--red-400); --state-paused:var(--neutral-300);

  /* Residency and custody */
  --residency-local:var(--signal-400); --residency-cloud:var(--iris-400);
  --residency-offline:var(--neutral-400);
  --custody-agent:var(--volt-500); --custody-user:var(--neutral-100);

  /* Surfaces */
  --surface-base:var(--ink-0); --surface-chrome:var(--ink-25);
  --surface-rail:var(--ink-50); --surface-inspector:var(--ink-50);
  --surface-stage:var(--ink-75); --surface-raised:var(--ink-100);
  --surface-elevated:var(--ink-150); --surface-overlay:var(--ink-200);
  --surface-glass:rgba(19,24,37,0.78); --surface-input:#0A0D15;
  --surface-hover:rgba(160,176,220,0.05); --surface-pressed:rgba(160,176,220,0.08);
  --surface-selected:rgba(107,145,255,0.10); --surface-selected-strong:rgba(107,145,255,0.16);
  --surface-accent-subtle:rgba(76,125,255,0.12); --surface-waiting-subtle:rgba(245,185,74,0.10);
  --surface-error-subtle:rgba(247,102,109,0.10); --surface-completed-subtle:rgba(82,221,171,0.09);

  /* Lines */
  --line-subtle:rgba(150,165,210,0.07); --line-default:rgba(150,165,210,0.11);
  --line-strong:rgba(150,165,210,0.18); --line-highlight:rgba(255,255,255,0.04);
  --focus-ring:var(--volt-400); --scrim:rgba(4,5,8,0.62);

  /* Actions */
  --action-primary-bg:var(--volt-600); --action-primary-bg-pressed:var(--volt-700);
  --action-danger-bg:var(--red-600);

  /* Type families */
  --font-sans:"IBM Plex Sans","Segoe UI Variable","SF Pro Text",system-ui,sans-serif;
  --font-mono:"JetBrains Mono","Cascadia Mono","SF Mono",ui-monospace,monospace;

  /* Spacing */
  --space-0:0px; --space-px:1px; --space-0_5:2px; --space-1:4px; --space-1_5:6px;
  --space-2:8px; --space-2_5:10px; --space-3:12px; --space-4:16px; --space-5:20px;
  --space-6:24px; --space-8:32px; --space-10:40px; --space-12:48px; --space-16:64px; --space-20:80px;

  /* Controls and layout */
  --control-xs:20px; --control-s:24px; --control-m:28px; --control-l:32px; --control-xl:40px;
  --chrome-h:44px; --spine-h:28px; --rail-w:232px; --rail-w-collapsed:56px;
  --inspector-w:360px; --composer-max-w:760px; --reading-max-w:720px;

  /* Radius */
  --radius-0:0px; --radius-xs:3px; --radius-s:5px; --radius-m:7px;
  --radius-l:10px; --radius-xl:14px; --radius-full:999px;

  /* Shadows and glow */
  --shadow-e1:inset 0 1px 0 rgba(255,255,255,0.04),0 1px 2px rgba(0,0,0,0.35);
  --shadow-e2:inset 0 1px 0 rgba(255,255,255,0.045),0 0 0 1px rgba(150,165,210,0.11),0 6px 16px -6px rgba(0,0,0,0.55);
  --shadow-e3:inset 0 1px 0 rgba(255,255,255,0.05),0 0 0 1px rgba(150,165,210,0.16),0 16px 36px -10px rgba(0,0,0,0.65),0 4px 10px -4px rgba(0,0,0,0.4);
  --shadow-e4:inset 0 1px 0 rgba(255,255,255,0.06),0 0 0 1px rgba(150,165,210,0.20),0 32px 72px -16px rgba(0,0,0,0.75),0 8px 20px -8px rgba(0,0,0,0.5);
  --glow-volt:0 0 0 1px rgba(107,145,255,0.45),0 0 28px -6px rgba(76,125,255,0.45);
  --glow-amber:0 0 0 1px rgba(245,185,74,0.45),0 0 24px -6px rgba(245,185,74,0.35);

  /* Blur */
  --blur-s:blur(10px) saturate(130%); --blur-m:blur(18px) saturate(140%); --blur-l:blur(32px) saturate(150%);

  /* Z-index */
  --z-base:0; --z-state-light:1; --z-lattice:2; --z-content:10; --z-sticky:100;
  --z-rail:200; --z-inspector:210; --z-rail-peek:300; --z-dropdown:1000; --z-popover:1100;
  --z-toast:1200; --z-scrim:1300; --z-modal:1310; --z-palette:1400; --z-custody:1500; --z-tooltip:1600;

  /* Row heights (Default density; Compact and Comfortable override below) */
  --row-nav:30px; --row-1:32px; --row-2:52px; --row-action:30px; --row-table:32px;
}
[data-density="compact"] { --row-nav:28px; --row-1:28px; --row-2:44px; --row-action:26px; --row-table:28px; }
[data-density="comfortable"] { --row-nav:34px; --row-1:40px; --row-2:60px; --row-action:36px; --row-table:40px; }
[data-tier="B"], [data-tier="C"] { --surface-glass:rgba(24,30,45,0.97); }
```

Typography utility classes (`.t-display-l` through `.t-mono-xs`) are generated from the table in 5.4 into `typography.css`, one class per token, each setting `font-family`, `font-size`, `line-height`, `font-weight`, and `letter-spacing`.

## 6. Motion system

Motion in SXCLAW is a language with a fixed vocabulary: 8 durations, 5 easing curves, 6 springs, and a catalogue of 27 named transitions. Every animation in the product is one of these, implemented from the `motion.ts` file at the end of this section.

### 6.1 Motion principles

1. **Motion explains cause.** Things move from where they came from and toward where they go. A task created in the Composer grows out of the Composer.
2. **User-initiated motion is fast.** Anything the user triggers shows feedback in under 100 ms and completes in under 320 ms. Only system events (completion, Wake Ripple) may take longer.
3. **Exits are quicker than entrances.** Exit duration is 0.66 times the matching entrance.
4. **Springs for spatial, curves for opacity.** Position, scale, and rotation use springs so they can be interrupted and retargeted with velocity. Opacity and colour use duration plus easing.
5. **Everything is interruptible.** A new state retargets the running animation from its current value and velocity. Animations never queue behind each other.
6. **Rest means still.** When the agent is idle and the user is not interacting, no animation runs anywhere.

### 6.2 Duration tokens

| Token | ms | Use |
| --- | --- | --- |
| `motion.instant` | 0 | Reduced-motion swaps, focus rings |
| `motion.micro` | 80 | Hover fills, press feedback, colour changes on small controls |
| `motion.fast` | 140 | Tooltips, small fades, exits of menus, icon swaps |
| `motion.normal` | 220 | Menus, popovers, tab content, row insertion |
| `motion.moderate` | 320 | Composer expansion, route transitions, panel content |
| `motion.slow` | 480 | Completion fills, large layout changes |
| `motion.cinematic` | 780 | Wake Ripple, Mission Control morph (as a whole sequence) |
| `motion.ambient` | 900 | State Light cross-fades, workspace light change |

### 6.3 Easing tokens

| Token | Cubic bezier | Use |
| --- | --- | --- |
| `ease.standard` | (0.2, 0, 0, 1) | Default for opacity and colour changes |
| `ease.enter` | (0.05, 0.7, 0.1, 1) | Things arriving: strong deceleration |
| `ease.exit` | (0.3, 0, 0.8, 0.15) | Things leaving: gentle acceleration |
| `ease.inOut` | (0.65, 0, 0.35, 1) | Symmetric loops such as the Skeleton Sheen |
| `ease.linear` | linear | Continuous rotation and progress only |

### 6.4 Spring tokens

Spring values use the stiffness, damping, mass convention of the Motion library (framer-motion).

| Token | Stiffness | Damping | Mass | Damping ratio | Overshoot | Settles in | Use |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `spring.snappy` | 520 | 40 | 1 | 0.88 | under 1% | 230 ms | Menus, indicators, toggles, pills |
| `spring.smooth` | 300 | 34 | 1 | 0.98 | none | 380 ms | Panels, Composer, Seal, halos |
| `spring.soft` | 180 | 26 | 1 | 0.97 | none | 490 ms | Core listening nudges, large surfaces |
| `spring.firm` | 700 | 30 | 1 | 0.57 | 11% | 270 ms | Error flinch, press release |
| `spring.strike` | 1100 | 24 | 0.7 | 0.43 | 22% | 240 ms | The Strike only |
| `spring.layout` | 420 | 42 | 1 | 1.02 | none | 320 ms | FLIP layout: Rail collapse, list reorder, Inspector reflow |

### 6.5 Distance, scale, blur tokens

| Token | Value | Use |
| --- | --- | --- |
| `shift.xs` | 2 px | Tooltips |
| `shift.s` | 4 px | Row content, tab content |
| `shift.m` | 8 px | Route transitions, modals, cards |
| `shift.l` | 16 px | Toasts, Steer Bar, Inspector |
| `shift.xl` | 24 px | Step Track entry, large panels |
| `scale.press` | 0.97 | Pressed buttons and chips |
| `scale.pop` | 0.96 to 1 | Popovers, menus |
| `scale.modal` | 0.98 to 1 | Modals, palette |
| `scale.lift` | 1.02 | Dragged items |
| `blur.enter` | 6 px to 0 | Only on palette, modals, toasts (all under 480 x 480 px of animated area or composited separately) |

### 6.6 Choreography rules

1. **Container, then content.** A container arrives first; its content starts 40 ms later.
2. **Stagger.** Lists stagger 24 ms per item for the first 8 items. Items 9 and beyond arrive together with item 8. Maximum total stagger: 168 ms.
3. **One hero per event.** Each event has one main motion. Everything else is a supporting fade.
4. **Shared elements.** Elements that exist in two places move between them with a shared layout ID: the search trigger becomes the palette field, a task row becomes the task header, the home Composer becomes the Steer Bar, the Rail's active indicator slides between items, tab underlines slide between tabs.
5. **Don't move what the user is reading.** During a run, content above the user's scroll position never shifts. New rows insert only at the live edge when the user is at the live edge.
6. **Loop budget.** At most three continuous loops may run at once in the whole app: the Core loop, one hairline progress per running action (visible ones only), and one Skeleton Sheen group.
7. **Offscreen means stopped.** Any loop whose element is not visible (IntersectionObserver or window hidden) pauses.

### 6.7 Transition catalogue

Every transition in the product. "Enter" and "Exit" values are from and to. All use `transform` and `opacity` unless noted.

| # | Transition | Trigger | Motion specification |
| --- | --- | --- | --- |
| T1 | Route change (Stage) | Rail, palette, link | Outgoing: opacity 1 to 0, y 0 to -4, 140 ms `ease.exit`. Incoming: opacity 0 to 1, y 8 to 0, 220 ms `ease.enter`, starting 60 ms after the outgoing starts. Rail, Top Chrome, Spine never move. |
| T2 | Inspector open | Toggle, selection | Panel x 24 to 0, opacity 0 to 1, `spring.smooth`. Stage reflows with `spring.layout`. Tab content arrives 40 ms later. |
| T3 | Inspector close | Toggle, Esc when Inspector focused | Panel x 0 to 16, opacity to 0, 160 ms `ease.exit`. Stage reflows with `spring.layout`. |
| T4 | Composer focus | Click, Ctrl+L, typing on Command Center | Border cross-fades to the Composer Edge gradient (pseudo-element opacity, 220 ms). `glow.volt` pseudo-element opacity 0 to 1, 220 ms. Core Idle to Ready. Context Strip and Mode Strip y 6 to 0, opacity 0 to 1, staggered 40 ms. |
| T5 | Composer grow | Text wraps past one line | Height follows content via layout animation with `spring.smooth`, from 152 px to a maximum of 306 px, then the text well scrolls. |
| T6 | Task launch | Enter in the Composer | See 6.9. The Composer morphs into the Task header; the Core travels with it. 480 ms perceived. |
| T7 | Mission Control morph | A run goes live on a Task screen | Step Track x -24 to 0, opacity 0 to 1, `spring.smooth`. Live Surface scale 0.98 to 1, opacity 0 to 1, 320 ms. Steer Bar y 16 to 0 starting at 120 ms. Wake Ripple at 120 ms if the agent just woke. |
| T8 | Plan streaming | Agent emits steps | Each new step row: layout insert, content y 4 to 0 and opacity, 180 ms `ease.enter`. Skeleton rows below fade out as real rows replace them. |
| T9 | Action start | `action.started` | Row inserts at the live edge (layout, 180 ms). A 2 px volt hairline under the row runs an indeterminate 40 px segment left to right, 900 ms linear loop, until the result arrives. |
| T10 | Action commit | `action.committed` | The Strike (section 3.3) on Core, row, and screen. |
| T11 | Action complete | `action.completed` | Hairline fills to 100% over 140 ms, then fades over 140 ms. Status icon cross-fades running to done with scale 0.8 to 1, 160 ms. Duration label fades in. After 600 ms the row's text settles from `text.primary` to `text.secondary`. |
| T12 | Step complete | `step.completed` | Step check icon draws via `stroke-dashoffset`, 180 ms. Step row collapses its action list (layout, `spring.layout`) unless the user expanded it. Progress ticks advance on the Core and the scrubber. |
| T13 | Run complete | `run.completed` | Core Seal. State Light to seal. Completion Summary rises from the Steer Bar position (y 12 to 0, opacity, `spring.smooth`). Steer Bar cross-fades into the Follow-up Composer. Custody Frame turns seal and fades. |
| T14 | Error | `action.failed` or `run.failed` | Failing row fill cross-fades to `surface.errorSubtle` over 220 ms. A 2 px red bar on its left edge grows scaleY 0 to 1 in 180 ms. Error panel expands below the row (layout). Core Error flinch. No shaking of any container. |
| T15 | Approval request | `approval.requested` | Approval Card enters at the top of the Now tab (y 8 to 0, opacity, `spring.snappy`). `glow.amber` pseudo-element 0 to 1 over 320 ms. Core to Waiting. Custody Frame to amber. If the app is in the background, the Custody Pill expands and a system notification fires. |
| T16 | Approval resolved | Approve or Deny | Card compresses: its body collapses (layout), leaving a one-line "Approved by you, 14:02" row that settles into the timeline. Approve also fires a Strike. |
| T17 | Hover (rows, buttons) | Pointer enter and leave | Enter: `surface.hover` overlay opacity 0 to 1 in 80 ms. Leave: 140 ms. No scale on hover, ever. |
| T18 | Focus | Keyboard focus | Focus ring appears instantly (no animation). Only the Composer's glow animates (T4). |
| T19 | Rail collapse and expand | Ctrl+B, button, auto | Labels and group names fade out in 100 ms first. Rail and Stage change size with FLIP layout, `spring.layout`. Icons stay fixed at 20 px from the left edge so they do not move. On expand, labels fade in 80 ms after the layout settles. |
| T20 | Workspace switch | Selection in switcher | See 11.4. Stage content exits (opacity to 0, scale 0.99, 160 ms). State Light neutral layer cross-fades to the new tint (900 ms). The Top Chrome workspace dot runs a mini aperture shutter (3 arcs close then open, 360 ms). New content enters with T1 timing, staggered. |
| T21 | Modal | Open and close | Scrim opacity 0 to 1, 220 ms. Dialog opacity 0 to 1, scale 0.98 to 1, y 8 to 0, blur 6 to 0 px, `spring.snappy`. Exit: opacity to 0, scale 0.99, 140 ms `ease.exit`. |
| T22 | Toast | Enter, stack, exit | Enter from bottom-right: y 16 to 0, opacity, blur 6 to 0, `spring.snappy`. Existing toasts shift up via layout. Exit: x 24, opacity 0, 140 ms. The timeout shows as a 24-tick bar that drains tick by tick. |
| T23 | Skeleton Sheen | Loading lists and panels | Only after 300 ms of waiting (fast loads never flash skeletons). A 120 px band of white at 5% moves left to right via `translateX` over 1400 ms, `ease.inOut`, looping. Paused when offscreen. |
| T24 | Context switch in Inspector | Selecting another step or action | Content cross-fades in 140 ms with y 4 to 0. The tab bar and header stay put. |
| T25 | Model switch | Model Selector choice | Chip label: old text y 0 to -8 and fades, new text y 8 to 0 and fades in, 180 ms. Provider glyph scale 0.8 to 1. While connecting, a 12-tick bar in the chip fills. On connected, the Spine model segment text flashes to `text.primary` and back over 600 ms. |
| T26 | Computer access on | Grant or agent takes custody | Custody Frame sequence (3.6). Core custody ring draws with `stroke-dashoffset` over 360 ms. Custody Pill drops from y -12 to 0 with `spring.snappy`. First time only: a one-line coach mark under the pill for 6 s. |
| T27 | Drag and drop | File dragged over window | All valid drop zones show corner brackets (scale 0.8 to 1, `spring.snappy`) and `surface.accentSubtle` fill (opacity 0 to 1, 140 ms). The Composer becomes the primary target with "Drop to add as context". The dragged item lifts to scale 1.02 with `shadow.e2`. |

Also standard everywhere: tab underlines slide between tabs with `spring.snappy`; chevrons rotate 90 degrees with `spring.snappy`; numbers that change use the digit roll (each changed digit slides 8 px, 140 ms); progress tick bars fill tick by tick, never as a smooth bar.

### 6.8 The Core state machine

&#91;embedded content: Core agent state machine · 7 states\]

The right-hand loop between Executing and Waiting repeats for every approval; Error can be entered from Thinking, Executing, or Waiting.

| From | To | Choreography |
| --- | --- | --- |
| Idle | Ready | Wake sweep: ticks light clockwise, 6.7 ms apart, 320 ms. Arcs rotate +15 degrees and scale to 0.92 with `spring.snappy`. Pupil scales in 0 to 1 with `spring.snappy`. |
| Ready | Idle | Composer blurred while empty. Ticks fade to base together in 220 ms. Arcs return with `spring.smooth`. Pupil scales out in 140 ms. |
| Ready | Thinking | Arc rotation ramps from 0 to full speed over 400 ms (never an instant jump). The wave grows from 12 o'clock over 300 ms. Colour cross-fades volt to iris over 320 ms. Wake Ripple fires. |
| Thinking | Executing | The 7-tick wave shrinks to the single head tick at the current progress position over 240 ms. Ticks from 12 o'clock to the head fill clockwise, 6.7 ms apart. Arc rotation decelerates to drift speed over 400 ms. Colour iris to volt over 320 ms. First time in a run: Wake Ripple. |
| Executing | Thinking | Replanning mid-run. Progress fill stays but dims to 50%. The wave runs over it. |
| Executing or Thinking | Waiting | Arcs decelerate over 240 ms, then rotate to open the top gap with `spring.smooth`. Ticks cross-fade to amber over 320 ms. The 5 gap ticks fade out over 180 ms. |
| Waiting | Executing | The gap closes (ticks fade in over 140 ms), amber to volt over 220 ms, and a Strike fires because the approval is a commit. |
| Executing | Completed | The Seal: remaining ticks fill clockwise in seal over 480 ms, arcs extend to meet over 360 ms with `spring.smooth`, pupil fades over 600 ms. |
| Any active | Error | The flinch: arcs retract to radius 11 and rotate -6 degrees, scale 1 to 0.94 to 1 with `spring.firm`. Error ticks turn red instantly; others dim over 220 ms. |
| Error | Thinking | On retry. Arcs return to normal radius with `spring.smooth`; the wave starts. No Wake Ripple unless 10 s have passed. |
| Any | Paused | Playback rate of all Core loops decelerates to 0 over 200 ms (not an instant freeze). Opacities halve over 200 ms. Pupil cross-fades to pause bars over 140 ms. |
| Paused | Previous | Playback rate ramps back to 1 over 200 ms. Pause bars cross-fade back to the pupil. |
| Any | Stopped | Ticks drain counter-clockwise over 420 ms in neutral. Arcs return to rest. Then Idle. |
| Completed | Idle | After 6 s without interaction: everything cross-fades to Idle over 900 ms. |

Implementation: the Core is one component driven by a single state value plus `progress` (0 to 1) and `custody` (boolean). It owns its animation clock. Parent components never animate its parts directly.

### 6.9 Signature choreography: Task launch

This is the most important sequence in the app. It turns a sentence into a running task in one continuous motion.

| Time | What happens |
| --- | --- |
| 0 ms | User presses Enter. The Composer text freezes (no longer editable). The send button shows the press state. The task is created locally and the route changes to `/tasks/:id`. |
| 0 to 320 ms | The Composer surface morphs (shared layout ID `composer-to-header`) from its Command Center position and size into the Task header at the top of the Stage. The objective text becomes the header title, cross-fading from `type.body.l` to `type.title.m`. `spring.layout`. |
| 0 to 320 ms | The Core (`core.l`) travels with the Composer to the header's left slot, scaling to `core.m`. Shared layout ID `core-primary`. |
| 60 ms | Command Center content (recent tasks, readiness) exits with T1 exit timing. |
| 120 ms | Core enters Thinking. Wake Ripple starts from the Core's new position. State Light cross-fades to iris. |
| 180 ms | The Step Track enters (T7). Three skeleton step rows appear staggered 24 ms. |
| 200 ms | The Steer Bar rises into place at the bottom of the Stage. It receives keyboard focus so the user can keep typing to steer. |
| 480 ms | Sequence settles. From here, T8 plan streaming takes over as steps arrive. |

If the user launches with Ctrl+Enter ("Launch in background"), none of this runs: the Composer clears with a 140 ms fade, a toast confirms "Task started" with the task title, and the Rail's Tasks badge increments with a digit roll.

### 6.10 Microinteractions

| Interaction | Specification |
| --- | --- |
| Pointer proximity | The Composer's send button, the primary button in dialogs, and Approve buttons carry a 96 px radial highlight child (white at 8%) that follows the pointer while it is within 48 px of the control. The child moves with `transform: translate()` and is clipped by `overflow: hidden`, so it composites without repaint. One shared `pointermove` listener per window, throttled to animation frames, updates at most 6 registered controls. |
| Press | `pointerdown`: scale to 0.97 over 80 ms `ease.standard`. Release: back to 1 with `spring.snappy`. Keyboard activation (Enter, Space) plays the same press. |
| Toggle switch | Thumb slides with `spring.snappy`. Track colour cross-fades in 140 ms. |
| Checkbox | Check path draws via `stroke-dashoffset` in 140 ms. |
| Icon state swaps | Cross-fade with scale 0.8 to 1 in 140 ms (copy to check, play to pause, bell to bell-dot). Copy reverts after 1.2 s. |
| Status changes | State dots never snap. Colour cross-fades 220 ms, and the shape changes with it (dot to ring for waiting, dot to check for complete). |
| Composer listening | Each keystroke nudges the Core's arcs +1.5 degrees with `spring.soft`. The Scope Meter re-estimates 250 ms after typing pauses and animates its ticks. |
| Selected items | Selection adds four corner brackets (6 x 6 px L shapes, 1.5 px, volt-400) that scale from 0.8 to 1 with `spring.snappy`, plus `surface.selected`. Used in the Step Track, Live Surface targets, and grid items. |
| Settle | Completed rows cross-fade their text from primary to secondary over 600 ms: finished work visibly settles into history. |
| Sticky headers | When content scrolls under a sticky header, the header's bottom `line.subtle` and a shadow pseudo-element fade in over 140 ms. |
| Tooltips | 500 ms delay for the first tooltip, 0 ms for tooltips within 800 ms of the last one closing. Enter: y 2 to 0 and opacity, 140 ms. |
| Scroll | Native scrolling and momentum. Scrollbars are 8 px, thumb `ink.300` at 60%, visible on hover and while scrolling, fade out 800 ms after scrolling stops. |

### 6.11 Reduced motion

Reduced motion is a full mode with its own rules. It activates when the OS reports `prefers-reduced-motion: reduce`, or when Settings, Accessibility, Motion is set to Reduced. Setting it to Full overrides the OS.

- All translate and scale movement becomes an opacity cross-fade of 120 ms.
- All springs become instant value changes with a 120 ms opacity cross-fade.
- Core loops stop. Each state is shown by a static configuration: Thinking shows 7 lit iris ticks at a fixed position plus the word "Thinking" next to the Core wherever space allows; Executing shows the progress fill, updated in discrete steps; Waiting shows the open gap in amber.
- The Strike becomes an instant appearance of the Strike Mark; the Core does not move; no on-screen reticle, only the 3 px dot for 600 ms.
- The Wake Ripple, Skeleton Sheen, and pointer proximity highlight are disabled.
- State Light still changes colour, with a 120 ms cross-fade.
- The Custody Frame appears with a 120 ms fade instead of the bracket sequence. It is never removed: custody must stay visible.
- Digit rolls become instant changes.
- Nothing that carries state is removed. Hierarchy, colour, shape, and text remain identical.

### 6.12 motion.ts

```ts
// SXCLAW Aperture motion tokens. Durations in seconds (Motion library convention).
export const duration = {
  instant: 0, micro: 0.08, fast: 0.14, normal: 0.22,
  moderate: 0.32, slow: 0.48, cinematic: 0.78, ambient: 0.9,
} as const;

export const ease = {
  standard: [0.2, 0, 0, 1],
  enter: [0.05, 0.7, 0.1, 1],
  exit: [0.3, 0, 0.8, 0.15],
  inOut: [0.65, 0, 0.35, 1],
  linear: [0, 0, 1, 1],
} as const;

export const spring = {
  snappy: { type: "spring", stiffness: 520, damping: 40, mass: 1 },
  smooth: { type: "spring", stiffness: 300, damping: 34, mass: 1 },
  soft:   { type: "spring", stiffness: 180, damping: 26, mass: 1 },
  firm:   { type: "spring", stiffness: 700, damping: 30, mass: 1 },
  strike: { type: "spring", stiffness: 1100, damping: 24, mass: 0.7 },
  layout: { type: "spring", stiffness: 420, damping: 42, mass: 1 },
} as const;

export const shift = { xs: 2, s: 4, m: 8, l: 16, xl: 24 } as const;
export const scale = { press: 0.97, pop: 0.96, modal: 0.98, lift: 1.02 } as const;
export const stagger = { step: 0.024, maxItems: 8 } as const;
export const exitFactor = 0.66;

// Reusable variants
export const variants = {
  routeIn:  { initial: { opacity: 0, y: shift.m }, animate: { opacity: 1, y: 0,
              transition: { duration: duration.normal, ease: ease.enter, delay: 0.06 } } },
  routeOut: { exit: { opacity: 0, y: -shift.s,
              transition: { duration: duration.fast, ease: ease.exit } } },
  pop:      { initial: { opacity: 0, scale: scale.pop }, animate: { opacity: 1, scale: 1,
              transition: spring.snappy }, exit: { opacity: 0, scale: 0.98,
              transition: { duration: duration.fast, ease: ease.exit } } },
  modal:    { initial: { opacity: 0, scale: scale.modal, y: shift.m, filter: "blur(6px)" },
              animate: { opacity: 1, scale: 1, y: 0, filter: "blur(0px)", transition: spring.snappy },
              exit: { opacity: 0, scale: 0.99, transition: { duration: duration.fast, ease: ease.exit } } },
  toast:    { initial: { opacity: 0, y: shift.l, filter: "blur(6px)" },
              animate: { opacity: 1, y: 0, filter: "blur(0px)", transition: spring.snappy },
              exit: { opacity: 0, x: shift.xl, transition: { duration: duration.fast, ease: ease.exit } } },
  panelRight: { initial: { opacity: 0, x: shift.xl }, animate: { opacity: 1, x: 0, transition: spring.smooth },
                exit: { opacity: 0, x: shift.l, transition: { duration: 0.16, ease: ease.exit } } },
  rowInsert: { initial: { opacity: 0, y: shift.s }, animate: { opacity: 1, y: 0,
               transition: { duration: 0.18, ease: ease.enter } } },
} as const;

// Motion mode: "full" or "reduced". Reads the OS setting and the user's override.
export type MotionMode = "full" | "reduced";
// useMotionMode() lives in src/motion/useMotionMode.ts and returns MotionMode.
// Components call reduce(variant) to convert any variant to a 120 ms opacity-only version.
```

## 7. Rendering, GPU acceleration, CPU fallback, and app size

SXCLAW renders on the GPU whenever one is usable and falls back to the CPU automatically, through three performance tiers chosen at launch and adjusted live by a frame monitor. The 1.5 to 2 GB install size is spent on local-first AI (on-device models and runtimes), not on the interface: a bigger install does not make animation smoother; the rendering rules in this section do.

### 7.1 Desktop runtime

- **Use Electron** (current stable, Chromium 128 or newer). The reason is real: Electron ships one rendering engine on Windows, macOS, and Linux, so GPU compositing, WebGL2, `backdrop-filter`, OffscreenCanvas, and the Long Animation Frames API behave identically everywhere.
- The Tauri alternative uses the operating system's web view (WebKitGTK on Linux), whose GPU compositing and backdrop blur are inconsistent. With a 2 GB budget, Electron's roughly 250 to 300 MB runtime cost is acceptable.
- If the existing SXCLAW app is on Tauri and must stay there, everything in this PRD still applies, but Linux WebKitGTK is capped at Tier B by the detector.
- UI stack: React 18 or newer, TypeScript (strict), Vite, the Motion library (framer-motion) for animation, Radix UI primitives for accessible behaviour, TanStack Virtual for long lists, Zustand for state. Section 16 explains each choice.

### 7.2 Turning the GPU on correctly (main process)

1. Hardware acceleration is on by default. Never call `app.disableHardwareAcceleration()` unless the user chose "Efficient (CPU)" or crash recovery demands it (7.5).
2. Before `app.ready`, append `enable-gpu-rasterization` and `enable-zero-copy` to the command line. Do not append `ignore-gpu-blocklist` by default: blocklisted drivers crash.
3. On dual-GPU laptops the integrated GPU is used by default to save battery. Settings, Performance offers "Prefer high-performance GPU". On macOS it relaunches with the `force_high_performance_gpu` switch. On Windows it opens the system Graphics settings page with instructions, because Windows controls this per app.
4. After `app.ready`, read `app.getGPUFeatureStatus()` and `await app.getGPUInfo('basic')`. Send the result to the renderer as a `GpuReport`: compositing on or off, WebGL2 on or off, rasterisation mode, vendor, device, and whether the renderer is software (SwiftShader, "Microsoft Basic Render Driver", or llvmpipe).
5. Listen to `app.on('child-process-gone')`. If the GPU process dies twice within 10 minutes, switch the session to Tier C and show a quiet toast: "Graphics reset twice. SXCLAW switched to Efficient mode." with a Relaunch with GPU off action.

### 7.3 The three performance tiers

| Feature | Tier A: Full (GPU) | Tier B: Balanced (light GPU) | Tier C: Efficient (CPU) |
| --- | --- | --- | --- |
| Chosen when | GPU compositing and WebGL2 on, hardware renderer, on AC power or battery above 40% | GPU compositing on but a weak or blocklisted WebGL, or on battery with "Balanced on battery" on, or frame monitor downgrade | Software rendering, GPU off, two GPU crashes, or the user picked Efficient |
| Core renderer | Canvas2D drawn in a worker via OffscreenCanvas, at the display's refresh rate (up to 120 Hz) | Canvas2D on the main thread, capped at 60 fps | Canvas2D capped at 30 fps; drawn only while its state has a loop |
| State Light | Six cross-fading layers | Six cross-fading layers | Fixed neutral layer |
| Wake Ripple | WebGL2 fragment shader | `clip-path` circle reveal | Off |
| Glass surfaces | `backdrop-filter` blur | Opaque at 97% | Opaque at 97% |
| Blur in transitions | On | Off (opacity and transform only) | Off |
| Strike Reticle on screen | Full | Full | Dot only |
| Pointer proximity highlight | On | On | Off |
| Shadows | Full token values | e3 and e4 reduced to their first two layers | e3 and e4 reduced to their first two layers |
| Skeleton Sheen | On | On | Static skeleton at 6% |
| Live screen stream in Mission Control | Up to 30 fps, hardware decoded | Up to 15 fps | 5 fps |

The renderer sets `data-tier="A"`, `"B"`, or `"C"` on `<html>`. CSS and components read that attribute; no component checks hardware itself.

### 7.4 The Wake Ripple shader (Tier A)

- One `<canvas>` sized to the Stage, behind content (`z.lattice`), with one WebGL2 context created at startup and kept alive but idle. Never create a new context per ripple.
- Uniforms: `u_res` (canvas size in device pixels), `u_origin` (Core centre), `u_radius` (current ring radius), `u_band` (140 px times device pixel ratio), `u_color` (state colour, linear RGB), `u_dpr`.
- The fragment shader draws the 24 px dot lattice (dot radius 0.6 px times dpr) at base alpha 0.045 and adds `0.16 * exp(-((d - u_radius)^2) / (2 * sigma^2))` in `u_color` where `d` is the distance to `u_origin` and sigma is 40 px times dpr.
- The ripple animates `u_radius` from 0 to the farthest corner distance over 780 ms with `ease.enter` (evaluate the bezier on the CPU each frame). After the last frame, the canvas renders the plain lattice once and stops its loop.
- When no ripple runs, the lattice is a static CSS background (`radial-gradient` dots, `background-size: 24px 24px`), and the canvas is hidden. Zero cost at rest.

### 7.5 Performance modes the user controls

Settings, Performance, Rendering mode:

| Mode | Behaviour |
| --- | --- |
| Auto (default) | Detector picks the tier; the frame monitor may lower it |
| Maximum | Tier A whenever hardware allows; the frame monitor may still lower it for the session |
| Balanced | Always Tier B |
| Efficient (CPU) | Always Tier C. Offers "Also turn off GPU acceleration" (applies at next launch) |

Sub-option: "Use Balanced on battery" (default on). The Resource popover in the Spine shows the active tier and why, for example "Balanced: on battery".

### 7.6 Live frame monitor

- Uses a `PerformanceObserver` for `long-animation-frame` entries plus a frame-delta sampler that runs only while an animation is active.
- Downgrade rule: in any 3 s window with animation running, if the 95th-percentile frame time exceeds 1.25 times the refresh interval (20 ms at 60 Hz) or more than 10% of frames drop, lower the tier by one for this session and log it.
- Upgrade rule: never within a session, except when the downgrade reason was temporary (battery) and has been clear for 10 minutes.
- **Yield to inference.** When a local model is generating on the same GPU, the UI yields: Core loops cap at 30 fps, the Wake Ripple is skipped, and the live stream drops to 15 fps. The model's speed matters more than decoration. The Resource popover says "Yielding GPU to local model".

### 7.7 What runs where

| Process or thread | Responsibilities | Must never |
| --- | --- | --- |
| Main process | Windows, IPC hub, global shortcut, tray, power monitor, GPU report, custody overlay windows | Parse large data or block on the network |
| Renderer main thread | React tree, input, layout, Motion animations | Run any task longer than 8 ms while an animation is active |
| Worker: search | Palette index and fuzzy search for tasks, files, skills, commands, settings | Touch the DOM |
| Worker: text | Markdown parsing, syntax highlighting, diff computation, log formatting |  |
| Worker: Core (Tier A) | Draws every Core instance through OffscreenCanvas |  |
| Worker: images | Screenshot decode and downscale via `createImageBitmap`, thumbnail cache |  |
| Utility process | File indexing and watching, embeddings requests to the local runtime |  |
| Agent runtime process | The agent loop, tools, computer control, local inference (GPU via CUDA, Metal, or Vulkan; CPU with AVX2 otherwise) | Share the renderer's thread |
| Overlay windows (one per display) | Custody Frame, Strike Reticle, cursor halo, Custody Pill | Accept mouse input except on the Pill |

**Overlay window setup:** `new BrowserWindow({ transparent: true, frame: false, focusable: false, skipTaskbar: true, hasShadow: false })`, then `setAlwaysOnTop(true, 'screen-saver')`, `setIgnoreMouseEvents(true, { forward: true })` (the Pill region turns mouse events back on while hovered), `setVisibleOnAllWorkspaces(true)`, and `setContentProtection(true)`. Content protection hides the overlay from screen captures on Windows and macOS, so the agent never sees its own frame in its screenshots. On Linux, where content protection is unavailable, the agent's capture call first tells the overlay to hide its layers for one frame, captures, then restores them within 50 ms.

### 7.8 GPU-friendly rendering rules for every component

1. Animate only `transform` and `opacity` (rule 3 in section 0). The Motion library sets and removes `will-change` during animation; never leave `will-change` set permanently.
2. No more than 30 promoted layers at any time. Verify in Chromium DevTools, Layers panel.
3. Rows, cards, and panels use `contain: layout paint`. Long offscreen sections (step details, logs) use `content-visibility: auto` with `contain-intrinsic-size`.
4. Lists over 60 rows use TanStack Virtual with a 6-row overscan.
5. Screenshots decode off-thread and display as thumbnails at up to 2 times their on-screen size. Full resolution loads only when zoomed.
6. Backdrop blur never sits over moving video. Glass over the Live Surface uses `blur.s`.
7. No `setInterval` for visuals. One shared animation-frame scheduler drives the Core, the ripple, meters, and counters.
8. High-frequency agent events (up to 50 per second) are buffered and flushed into the store once per animation frame. Rows subscribe with selectors so only changed rows re-render.
9. React: every row component is memoised; props are stable; no inline object props in lists.
10. Resource meters in the Spine update once per second, not per frame.

### 7.9 Performance budgets

| Measure | Budget |
| --- | --- |
| Cold start to interactive Command Center | Under 1.8 s (Tier A, SSD); under 3.0 s (Tier C) |
| Global hotkey to Composer focused (app in tray) | Under 120 ms |
| Keystroke to paint in Composer | Under 16 ms p95 |
| Route change | Under 150 ms to first paint of the new screen |
| Command Palette open | Under 80 ms p95 |
| Palette results per keystroke with 10,000 items | Under 30 ms |
| Live run with 50 events per second | Stays above 55 fps on Tier A |
| Renderer memory | Under 250 MB idle; under 450 MB with a 1,000-action run open |
| CPU when idle and visible | Under 0.5%, zero animation frames |
| Initial renderer JavaScript | Under 4 MB gzipped; each route lazy-loaded |

### 7.10 App size budget

SXCLAW ships two installers with the identical interface. The difference is how much local AI is inside.

| Part | Standard installer | Full offline installer | Why it exists |
| --- | --- | --- | --- |
| Electron runtime (Chromium, Node, V8, ICU) | 250 to 300 MB | 250 to 300 MB | Consistent GPU rendering on every OS |
| Interface bundle (JavaScript, CSS, locales) | 15 to 25 MB | 15 to 25 MB | The UI in this PRD |
| Fonts (IBM Plex Sans, JetBrains Mono, variable WOFF2) | 2 MB | 2 MB | Local-first: no web font requests |
| Icons, shaders, grain texture, motion assets | Under 3 MB | Under 3 MB | Signature visuals |
| Sound pack (6 cues, Opus) | 1 MB | 1 MB | Optional audio feedback |
| Local inference runtime (CPU build plus GPU builds: CUDA and Vulkan on Windows and Linux, Metal on macOS) | 150 to 450 MB | 150 to 450 MB | Runs models on the GPU when present, CPU otherwise |
| Screen understanding (OCR and UI element detection models) | 60 to 150 MB | 60 to 150 MB | Computer control |
| Local embedding model for file search | Downloaded on first use | 60 to 130 MB | On-device semantic search |
| Starter local language model (3 to 4 billion parameters, 4-bit) | Downloaded on first use | 0.9 to 1.2 GB | Works fully offline from minute one |
| **Total installed** | **About 0.5 to 0.95 GB** | **About 1.5 to 2.0 GB** |  |

The Models screen (11.6) shows, for each local model, whether it runs on the GPU or the CPU and how much memory it uses, so the user sees where the size and the compute go.

## 8. Application shell and layout grid

The window is always five regions: Top Chrome, Rail, Stage, Inspector, and Spine. Only the Stage changes layout between screens; the four frame regions stay put, so the user never loses their bearings.

&#91;embedded content: Application shell · 5 regions, not to scale\]

The Stage is the only region with State Light and the dot lattice; the frame regions are opaque and quiet so the agent's activity always reads as the brightest thing in the window.

### 8.1 Region anatomy

| Region | Size | Surface | Scrolls | Contents |
| --- | --- | --- | --- | --- |
| Top Chrome | Full width, 44 px | `surface.chrome`, bottom `line.subtle` | Never | Platform inset, Workspace Switcher, breadcrumb, search trigger, agent status, Inspector toggle, window controls (4.3) |
| Rail | 232 px expanded, 56 px collapsed, full height between Chrome and Spine | `surface.rail`, right `line.subtle` | Only the Recent list | Search row, 3 groups of destinations, Pinned, Recent, Settings, collapse button (4.2, 4.6) |
| Stage | Fills the remaining width; minimum 560 px | `surface.stage` plus State Light and lattice | Its content scrolls | The current screen |
| Inspector | 360 px default, 300 to 560 | `surface.inspector`, left `line.subtle` | Its tab content scrolls | Contextual tabs (4.7) |
| Spine | Full width, 28 px | `surface.chrome`, top `line.subtle` | Never | Status segments (4.4) |

### 8.2 Stage grid and spacing

| Window width | Stage side padding | Stage top padding | Column gutter | Notes |
| --- | --- | --- | --- | --- |
| 1180 to 1279 | 16 px | 16 px | 16 px | Rail auto-collapsed; Inspector overlays instead of pushing (15.2) |
| 1280 to 1439 | 24 px | 20 px | 16 px |  |
| 1440 to 1919 | 32 px | 24 px | 24 px | Reference layout |
| 1920 to 2559 | 40 px | 24 px | 24 px | Inspector default widens to 400 px |
| 2560 and wider | 48 px | 32 px | 32 px | Mission Control gains a third column (15.2) |

- Stage content uses a 12-column fluid grid inside the padding.
- Reading content (agent messages, summaries, settings forms) is capped at `--reading-max-w` (720 px) and left-aligned to the grid, never centred in a wide void.
- The Command Center's Composer is centred horizontally at `--composer-max-w` (760 px).
- Vertical rhythm: sections within a screen are 32 px apart; items within a section 12 px; label to control 6 px.

### 8.3 Layout modes

| Mode | How to enter | What changes |
| --- | --- | --- |
| Standard | Default | Rail, Stage, optional Inspector |
| Focus | Ctrl+Shift+F, or the palette command "Focus mode" | Rail collapses to 0 (hidden), Inspector closes, Stage centres its content. Top Chrome and Spine stay, because custody and status must stay visible. Exit with the same shortcut or Esc. |
| Mission Control | A run goes live on a Task screen | The Stage splits into Step Track, Live Surface, and Steer Bar (section 10). The frame regions do not change. |
| Separate task window | Right-click a task, "Open in new window" | A second window with Top Chrome, Stage, Inspector, and Spine, no Rail. For second monitors and ultrawide setups. |

### 8.4 Window and platform behaviour

- **Title bar.** macOS: `titleBarStyle: 'hiddenInset'` with traffic lights at x 16, y 16, inside the 44 px Top Chrome. Windows: `titleBarStyle: 'hidden'` with `titleBarOverlay: { color: '#090B11', symbolColor: '#A3AABB', height: 44 }`, which keeps native minimise, maximise, close, and Windows 11 Snap Layouts; this replaces the custom controls in 4.3 on Windows. Linux: custom controls exactly as in 4.3.
- **Minimum size** 1180 x 720. Window size, position, and display are restored per display configuration.
- **Full screen** keeps the Top Chrome and Spine visible. They are part of the interface, not the window frame.
- **Global hotkey** (Ctrl+Space on Windows and Linux, Option+Space on macOS, rebindable): if SXCLAW is hidden, it shows and focuses the Composer; if it is focused, it hides.
- **Tray and menu bar icon:** a 16 px monochrome Core glyph (template image on macOS). States: idle glyph; running glyph (3 frames swapped at 4 fps only while a run is live); needs-you glyph with a filled dot. Its menu: New task, Show SXCLAW, Pause all runs, Revoke computer access, Quit.
- **Closing the window** with runs active asks once: "2 tasks are running. Keep running in the background?" with Keep running (default) and Stop and quit. The choice can be remembered.

### 8.5 Resizable splits

- Split handles (Rail edge when expanded, Inspector edge, Mission Control column divider) have an 8 px hit area and a 1 px visible line.
- Hover for 150 ms: the line becomes `line.strong` and the cursor becomes `col-resize`.
- Dragging shows the width in a mono tooltip ("360 px") beside the pointer. Snap points pull within 8 px.
- Double-click resets to default.
- Keyboard: focus the handle (F6 cycles regions; handles are in the tab order right after their panel), then Left and Right move it 8 px, Shift plus Left or Right 32 px, Home and End to minimum and maximum.

### 8.6 Scrolling containers

Only three things scroll: Stage content, Inspector tab content, and the Rail's Recent list. The Top Chrome, Spine, Rail groups, Steer Bar, and sticky headers never scroll away. Nested scrolling inside a scrolling container is allowed only for code blocks, diffs, and tables wider than their container (horizontal only).

## 9. Screen: Command Center and the Composer

The Command Center is a cockpit, not an empty chat: one strong Composer that reads like a command sentence (what, with what, how), with live runs, approvals, and recent work arranged beneath it. It is the default route and the place the global hotkey lands.

### 9.1 Purpose, goal, hierarchy

| Item | Specification |
| --- | --- |
| Purpose | Start tasks, see everything live at a glance, resume recent work. |
| User goal | "Get this done" in one sentence, or "what's happening and does anything need me?" in one glance. |
| Visual hierarchy (in order of attention) | 1. Composer. 2. Needs You strip (only when present, amber). 3. Running Now. 4. Recent. 5. Quick Starts and Readiness. |
| Design rationale | A chat home invites conversation. A command sentence invites delegation. Splitting the input into What, With, and How makes the agent's capabilities visible without a settings panel. |

### 9.2 Layout at 1440 x 900 (Rail expanded, Inspector closed)

- **Command column**: 760 px wide, centred in the Stage. At 1920 px and wider it becomes 960 px and the area below the Composer splits into two columns (600 px and 336 px, 24 px gap).
- **System readout**: one line, 20 px above the Composer, `type.caps.xs`, `text.tertiary`. It reads like an instrument: the workspace tint dot, then "RESEARCH  ·  ON-DEVICE  ·  COMPUTER READY  ·  2 RUNNING". Each segment is a button that opens the matching popover. No greeting, no marketing headline.
- **Composer top edge** sits at the larger of 96 px or 22% of the Stage height from the Stage top: the optical upper third, not dead centre.
- **Below the Composer**, 32 px gap, then sections in this order, each with a `type.caps.xs` label row: NEEDS YOU (amber label, only when approvals exist), RUNNING NOW (only when runs are live), RECENT, QUICK STARTS, READINESS (only when something is not ready).
- The Stage shows the dot lattice and State Light. Everything below the Composer sits directly on the Stage surface as rows, not cards.

### 9.3 The Composer: anatomy

The Composer is one surface with three rows. Each row has a fixed `type.caps.xs` label in `text.tertiary`, 44 px wide, so the whole surface reads as a sentence: *Tell SXCLAW* \[intent\] *WITH* \[context\] *HOW* \[mode, agent, model, computer\].

| Part | Size | Specification |
| --- | --- | --- |
| Shell | 760 x 152 px at rest | `surface.raised`, `radius.l`, 1 px `line.default` border, `shadow.e1`. Padding 12 px top, 12 px sides, 7 px bottom. |
| Intent row | 56 px minimum, grows to 210 px (8 lines), then scrolls | `core.l` in a 48 px slot at the left (8 px inset). Text well starts 68 px from the shell's left. `type.body.l`. Placeholder "Tell SXCLAW what you want done" in `text.tertiary`. 16 px top and 18 px bottom padding so the first baseline aligns with the Core's centre. |
| Launch button | 40 x 40 px, bottom-right of the intent row | `radius.m`, `action.primary.bg`, 20 px launch glyph (an arrow built from the aperture arc) in `text.onAccent`. Disabled (`surface.pressed`, `text.disabled` glyph) while the intent is empty. Tooltip "Launch (Enter)". |
| WITH row | 36 px | Context chips (13.28), 24 px high, 6 px gap. First chip is always the workspace (tint dot and name, not removable). Then attached files, folders, apps, URLs, screenshots, tasks, and context items, each led by its residency glyph. Ends with a ghost "Add context" chip. More than fits: a "+3" chip opens the list. |
| Divider | 1 px | `line.subtle`, inset 12 px from each side. |
| HOW row | 40 px | Left to right: Mode Switch (13.7), Agent Profile chip, Model chip (13.8, compact), Computer chip (custody glyph and state word). Right-aligned: Scope Meter (13.6) and the key hint "Enter launch · Ctrl+Enter background" in `type.mono.xs`. |
| Focus treatment |  | Border cross-fades to `line.strong` plus the **Composer Edge**: a 1 px gradient along the top edge only, from transparent to volt-400 at 60% (30%), iris-400 at 40% (70%), to transparent. Static; it never rotates or shimmers. `glow.volt` fades in behind the shell. |
| Estimate preview | 28 px row, outside the shell, 8 px below it | Appears 600 ms after typing pauses, only when the agent runtime returns an estimate. Shows "Likely uses" followed by up to 5 capability-class glyphs with names (Files, Browser, Spreadsheet, Email, Terminal) and "About 4 steps". Fades in over 220 ms, y 4 to 0. Hidden when empty. |

### 9.4 The Composer: interaction model

1. **What.** The user types the outcome in plain language. Typing anywhere on the Command Center (when no other input is focused) focuses the Composer and inserts the character.
2. **With.** Context is added four ways: typing `@` opens the Context Picker inline at the caret (files, folders, apps, tasks, context items, open windows); dragging files onto the window (T27); pasting an image or file path; or Ctrl+Shift+A. Chosen items become chips in the WITH row and a styled mention token in the text.
3. **How.** Defaults come from the workspace. The user can change Mode (Alt+1 to Alt+4), Agent Profile (click), Model (Ctrl+M), and computer access (click the Computer chip, which opens the access popover with Ready, Off, and "Ask me first" options).
4. **Slash commands.** Typing `/` as the first character opens the Skill Picker: skills that can be invoked directly ("/organise-folder", "/summarise-pdfs"). Choosing one inserts a skill token and shows the skill's parameters as inline fields in the intent row.
5. **Launch.** Enter launches into Mission Control (6.9). Ctrl+Enter launches in the background and keeps the user on the Command Center. Shift+Enter inserts a new line.
6. **Recall.** Up arrow in an empty Composer recalls the previous intent. Ctrl+Z after launch within 3 s cancels the launch and restores the text (the run is stopped before any action commits).
7. **Autopilot guard.** Choosing Autopilot the first time in a workspace opens a small confirmation popover: "Autopilot runs without asking, except for actions you've set to always ask: deleting files, sending messages, payments." with Use Autopilot and Keep Act.

**Mode definitions** (shown in the Mode Switch tooltip and in 11.1):

| Mode | What SXCLAW does | Approvals | Core can Strike |
| --- | --- | --- | --- |
| Ask | Answers using allowed context. Changes nothing. | None needed | No |
| Plan | Builds a plan and stops. The user edits, reorders, removes, or approves steps, then it runs as Act. | The plan itself | After plan approval |
| Act (default) | Executes the plan. | Sensitive actions per the workspace's permission policy | Yes |
| Autopilot | Executes end to end. | Only actions marked Always ask | Yes |

### 9.5 The Composer: states

| State | Visual | Core |
| --- | --- | --- |
| Idle, empty | Rest treatment, placeholder visible, launch disabled | Idle |
| Focused, empty | Focus treatment (Composer Edge, glow), placeholder visible | Idle |
| Typing | Focus treatment, launch enabled | Ready; nudges on each keystroke |
| Estimating | Scope Meter ticks run a 3-tick travelling segment in `text.tertiary` | Ready |
| Ready to launch | Scope Meter shows the estimate; estimate preview row visible | Ready |
| Drag over | Corner brackets on the shell, `surface.accentSubtle`, label "Drop to add as context" centred in the intent row | Ready |
| Launching | Text frozen, launch button pressed, morph begins (6.9) | Thinking |
| Blocked | No model available at all: the HOW row's Model chip turns `state.error`, and an inline line under the shell says "No model is connected. Connect one or use the on-device model." with a button. Launch disabled. | Offline |
| Launch failed | Shell border `state.error` at 70% for 2 s, inline error line under the shell with the reason and Retry. Text is kept. | Error, then Idle |
| Disabled by policy | Workspace is read-only: intent row shows "This workspace is read-only" and Ask is the only mode | Idle |

### 9.6 Sections below the Composer

**Needs You** (only when at least one approval or question is pending, across all workspaces). Up to 3 rows, then "Show all 5". Each row: 32 px, a 2 px amber left bar, `core.s` in Waiting, the task title, the question in `text.secondary` ("Send email to 14 recipients?"), and right-aligned Review (secondary button) and Approve (primary, only when the approval is low risk). Enter on a focused row opens Review.

**Running Now.** One 52 px two-line row per live run: `core.s` with progress, task title, current step in `text.secondary` ("Step 3 of 6: Filling the expense form"), a 48-tick progress bar (13.20), elapsed time in mono, custody glyph when that run holds the computer, and hover actions Pause and Stop. Click opens Mission Control.

**Recent.** The 6 most recent finished tasks as 32 px rows: state glyph, title, output count ("3 outputs"), workspace dot when viewing across workspaces, relative time in mono. Hover actions: Re-run, Open outputs, More (context menu). "View all" goes to Tasks.

**Quick Starts.** Up to 6 text rows built from real signals, never canned examples: pinned skills, the user's own repeated tasks ("Weekly: summarise new PDFs in Reports"), and automations with suggested manual runs. Each row: capability-class glyph, the phrase, and a Tab-to-insert hint on hover. Choosing one fills the Composer; it does not launch.

**Readiness** (only if something is not ready). Rows for: model not connected, computer access not granted, files not indexed yet (with a tick bar and percentage), a capability needing re-authentication. Each row has one action button.

### 9.7 Interaction behaviour on the screen

- **Attention follows intent.** While the Composer is focused and has text, everything below it dims to 60% opacity over 220 ms. Blur or empty restores 100% over 220 ms. Needs You never dims.
- Clicking the system readout segments opens their popovers (workspace, residency, computer, runs).
- Rows follow the shared row behaviour in 13.1.

### 9.8 Animation behaviour

- Screen entry: the system readout and Composer arrive together (T1). Sections below stagger 24 ms each.
- Composer: T4 on focus, T5 on growth, 6.9 on launch.
- A newly live run slides into Running Now with a layout insert. A finishing run cross-fades its Core to the Seal, then after 2 s moves from Running Now to the top of Recent with a shared layout animation.
- A new approval inserts at the top of Needs You with T15's card entry at row scale (y 8 to 0, opacity, `spring.snappy`) and the amber bar growing scaleY 0 to 1.

### 9.9 Hover and focus

- Composer shell hover (unfocused): border to `line.strong` over 80 ms.
- Chips: hover `surface.hover`; the remove "x" appears on hover or focus only.
- Rows: `surface.hover`, hover actions fade in over 80 ms at the right edge and replace the metadata they cover.
- Focus inside the Composer moves in this order with Tab: intent text, WITH chips (arrow keys move between chips, Backspace removes the focused chip), Add context, Mode Switch (arrow keys change mode), Agent chip, Model chip, Computer chip, Launch.

### 9.10 Loading, empty, error

| Condition | Behaviour |
| --- | --- |
| App launching | The Composer is interactive immediately; it never waits for data. Running, Recent, and Readiness show skeleton rows only if loading exceeds 300 ms. |
| First run ever | Below the Composer: "Three ways to start" with three rows generated from what the user granted during onboarding (for example "Organise my Downloads folder by file type"), plus the Readiness checklist: on-device model, computer access, folders to index. No illustration. |
| No history in this workspace | Recent shows one line: "Tasks you run in Research appear here." and the shortcut hint Ctrl+N. |
| Tasks database unreadable | Recent shows an error panel (13.35): "Couldn't load recent tasks. The task database is locked by another process." with Retry and Show details. The Composer still works. |
| Model unreachable | Readiness row and the HOW row Model chip in `state.error`, with "Switch to on-device model". |

### 9.11 Responsive behaviour

| Width | Change |
| --- | --- |
| 1180 to 1279 | Command column fills the Stage minus padding (up to 760). HOW row hides the key hint and collapses the Agent chip into the Mode Switch's overflow menu. |
| 1280 to 1919 | Reference layout, single column below the Composer. |
| 1920 and wider | 960 px column; two columns below the Composer: Needs You, Running Now, and Recent on the left; Quick Starts and Readiness on the right. |
| Height under 800 | Composer top edge fixed at 64 px from the Stage top. Recent shows 4 rows. |

### 9.12 Keyboard

| Key | Action |
| --- | --- |
| Ctrl+N | New task: go to Command Center and focus an empty Composer |
| Ctrl+L | Focus the Composer from anywhere on this screen |
| Enter / Ctrl+Enter / Shift+Enter | Launch / launch in background / new line |
| Alt+1 to Alt+4 | Mode: Ask, Plan, Act, Autopilot |
| Ctrl+M | Model Selector |
| Ctrl+Shift+A | Add context |
| `@` and `/` | Context Picker and Skill Picker |
| Up (empty Composer) | Recall previous intent |
| Esc | Close picker, else clear selection, else blur the Composer |
| J and K (Composer not focused) | Move through rows below the Composer |
| A (on a focused Needs You row) | Approve, when the row allows it |

### 9.13 Accessibility

- The Composer is a `role="group"` labelled "New task". The intent field is a multiline `textbox` labelled "What do you want done". WITH and HOW rows are `role="group"` with labels "Context" and "How to run".
- The Scope Meter exposes its estimate as text ("Estimated: multi-step, 5 to 15 minutes").
- The Core in the Composer is `aria-hidden`; its state is announced once through a polite live region on change ("SXCLAW is ready", "Thinking").
- Needs You rows announce through an assertive live region when they appear ("Approval needed: Send email to 14 recipients").

### 9.14 Implementation notes

- The intent field is a contenteditable-free textarea with an overlay layer that renders mention tokens, so IME, spellcheck, and undo behave natively. Mention tokens are stored as `{type, id, label}` ranges.
- Draft text, chips, and HOW settings persist per workspace in local storage owned by the main process, saved 300 ms after the last change.
- The Composer is the same component in three sizes: Command (this section), Steer Bar (10.6), and Follow-up (10.9). One component, a `variant` prop.
- Shared layout IDs: `composer-to-header` on the shell, `core-primary` on the Core.

## 10. Screen: Agent execution (Mission Control)

When a run goes live, the Task screen transforms into Mission Control: the plan on the left, exactly what the agent sees and touches on the right, a scrubbable timeline below, and a Steer Bar to redirect it. At any moment the user can answer seven questions by looking, never by reading a log.

### 10.1 The seven questions and where they are answered

| Question | Primary answer | Secondary answer |
| --- | --- | --- |
| What is SXCLAW doing? | Active step and its live Action Row in the Step Track; Live Surface target line | Core state, Top Chrome agent status |
| Why is it doing it? | The step's "Why" line | Now tab: full rationale |
| What is it accessing? | Now tab: Access Ledger | Residency glyphs on Action Rows; Custody Frame |
| What has been completed? | Checked steps and settled Action Rows with Strike Marks | Scrubber ticks, Core progress fill |
| What is currently running? | Active step with its running hairline; Live Surface | Core Executing |
| What requires my approval? | Approval Card inline in the Step Track, amber | Custody Pill, Needs You, amber Custody Frame, system notification |
| What will happen next? | Upcoming steps below the active one, at 56% opacity | Now tab: "Next" line |

### 10.2 Layout

&#91;embedded content: Mission Control layout · Stage plus Inspector, not to scale\]

The Live Surface is the hero because it is the truth: the user sees the same pixels, pages, files, and commands the agent is acting on.

| Region | Size at 1440 x 900 | Specification |
| --- | --- | --- |
| Rail | Auto-collapses to 56 px when a run goes live at window widths under 1680 px; restores when the run ends | Unchanged otherwise |
| Run Header | Stage width, 56 px, sticky | `core.m` (shared ID `core-primary`), objective in `type.title.m` (one line, ellipsis), status line in `type.body.s` `text.secondary`: "Step 3 of 6 · 2m 14s · Act · Llama 3.1 8B, on-device". Right side: custody glyph when this run holds the computer, Pause (secondary button), Stop (ghost button, red text on hover), overflow menu. |
| Step Track | 38% of Stage width, minimum 320 px, maximum 440 px | `surface.raised`, right `line.subtle`, scrolls vertically. |
| Live Surface | Remaining Stage width | `surface.input`, 36 px view header plus the view. |
| Steer Bar | Floats 16 px above the Scrubber, centred on the Live Surface, width Live Surface minus 48 px, maximum 760 px, 48 px high | Glass (`surface.glass`, `blur.m`), `radius.l`, `shadow.e3`. |
| Timeline Scrubber | Stage width, 40 px, pinned to the Stage bottom | `surface.chrome`, top `line.subtle`. |
| Inspector | 360 px, open by default in Mission Control | Tabs: Now, Approvals, Context, Messages, Log |

### 10.3 Step Track

The plan, rendered as a vertical track. Each step is a node on a 1 px vertical line (`line.default`) running through a 28 px left gutter.

**Step node states** (12 px nodes on the track line):

| State | Node | Row treatment |
| --- | --- | --- |
| Pending | Hollow ring, 1.5 px, `text.tertiary` | Whole row at 56% opacity |
| Active | Volt ring with a 4 px volt dot inside; the ring's opacity breathes 60 to 100% on a 1.2 s sine | `surface.selected` background, corner brackets (6.10), expanded with live Action Rows |
| Waiting | Amber diamond (a 10 px rotated square) | Amber 2 px left bar; Approval Card replaces the next Action Row |
| Done | Seal filled circle with a check drawn in `surface.stage` colour | Collapsed to one line; text settles to secondary |
| Failed | Red filled circle with an x | `surface.errorSubtle`; error panel expanded |
| Skipped | Dashed ring (2 px dash) | Title struck through in `text.tertiary` |
| Replanned | Iris ring | A small "Revised" chip; hover shows the previous version |

The track line between done steps is `state.completed` at 50%; between the active step and pending steps it is `line.default`. As a step completes, the completed colour draws down the line segment to the next node over 320 ms (a `scaleY` reveal of a coloured line on top).

**Step Row anatomy** (collapsed 52 px, two lines):

- Line 1: node, step number in `type.mono.s` `text.tertiary` ("03"), title in `type.body.m`, right-aligned duration in mono and action count ("12 actions").
- Line 2: "Why:" plus the one-line rationale in `type.body.s` `text.secondary`, ellipsis.
- Expanded (active step, or user-expanded): Action Rows indented to 44 px, then a Checkpoint row when the step finishes.

**Action Row anatomy** (30 px, `--row-action`):

| Slot | Width | Content |
| --- | --- | --- |
| Mark | 16 px | Strike Mark for committed actions; a 4 px dot in `text.tertiary` for read-only actions; approval glyph for gates |
| Kind glyph | 16 px, 8 px gap | Click, Type, Key, Scroll, Read, Write, Move, Delete, Command, Navigate, Send, Search, Screenshot, Tool (13.23) |
| Description | Flexible | Verb in `text.secondary`, target in `text.primary`: "Click **Submit expense**", "Move **invoice-03.pdf** to Invoices/2026-08". Location in `type.mono.s` `text.tertiary` after a 8 px gap: "Chrome · expenses.acme.com". |
| Residency | 12 px | Shown only when the action sends data off-device |
| Duration | 48 px, right-aligned | Mono, for example "1.2s". Replaced by the running hairline while running. |

**Aggregation.** Consecutive similar actions merge into one row with a count so long runs stay readable: "Typed 142 characters into Description", "Read 36 files in /Reports". Click to expand. Aggregation applies when 4 or more same-kind actions hit the same target or folder within one step.

**Checkpoint row.** After each completed step: a bracket glyph, "Checkpoint" in `type.label.s` `text.tertiary`, and on hover "Restore to here". Restoring opens a confirmation listing exactly which files revert.

**Auto-scroll.** The track keeps the active step in view. If the user scrolled within the last 8 s, it stops following and shows a "Jump to live" chip at the bottom edge (L key).

### 10.4 Live Surface

The Live Surface shows the world the agent is acting on. It auto-follows the active action's kind; the user can pin a view to stop following.

**View header** (36 px): view tabs as a segmented control (Screen, Browser, Files, Terminal, Document; only views used in this run are shown), then the **target line** ("Clicking Submit expense in Chrome", with the domain or path in mono), residency glyph, Follow live toggle (on by default), Pop out (opens the view in its own window), and zoom (Fit, 100%, 200%).

| View | Shows | Signature details |
| --- | --- | --- |
| Screen | The controlled display, streamed (7.3 sets the frame rate), letterboxed with `surface.input` | Current target element outlined with 4 volt corner brackets that move to each new target with `spring.smooth`. Strike Reticle at every commit. Cursor halo. A "Your view" chip when the user takes over. |
| Browser | The page the agent operates, with a read-only URL row | Element highlight: target outlined with brackets; form fields being filled show the typed value highlighting in volt at 20% as it is typed. |
| Files | File operations as they happen | Moves show the path animating: the source path's changed segments slide and cross-fade into the destination segments over 320 ms. Edits show a unified diff (split view at Live Surface widths over 900 px). Deletions list files with a red strike line drawing across each name as it is deleted (amber Strike). New files show a preview. |
| Terminal | Commands and output | Prompt glyph, command in `type.mono.m` `text.primary`, streaming output in `text.secondary`, exit code chip (seal for 0, red otherwise), elapsed time. Output virtualised beyond 2,000 lines. |
| Document | Outputs being written (reports, emails, spreadsheets) | Text streams in with a 2 px volt caret; completed paragraphs settle to `text.primary`. Tables render as real tables. |

**Replay.** When the user scrubs back in time, the Live Surface shows the stored screenshot or state at that action, with a "REPLAY" chip in amber-free neutral styling (`surface.pressed`, `text.secondary`) and a "Return to live" button (L). The run keeps executing in the background; the Core and Step Track still show live state.

### 10.5 Timeline Scrubber

- A 40 px bar. The track is made of ticks: one 1 px tick per action, 3 px apart, grouped by step. Step boundaries are 12 px tall ticks with the step number above on hover; action ticks are 6 px tall.
- Tick colours: done `text.tertiary`, committed actions `state.executing` at 60%, amber for approvals, red for failures, seal for the final action of a completed run.
- When there are more actions than fit, ticks bin into groups; the bin's tick height reflects its action count (6 to 12 px).
- Checkpoints are bracket marks below the track.
- The playhead is a 2 px `text.primary` line with a mono time label. At the live edge it shows "LIVE" in `state.executing` and follows new ticks.
- Drag, click, or use Left and Right (one action), Shift plus Left or Right (one step), Home (start), End or L (live).

### 10.6 Steer Bar

- The Composer's compact variant. Placeholder: "Steer SXCLAW: add guidance, correct course" in `text.tertiary`.
- Enter sends guidance to the agent. The message appears in the Step Track as a small "You" note at the current position, and the agent may replan (Core goes to Thinking, the Step Track marks revised steps).
- When the agent asks a question, the Steer Bar switches to **Answer** mode: its border turns amber at 60%, the question appears above it as a single line, and suggested answers appear as chips when the agent provides them.
- Right side: Pause and Stop icon buttons, and an Attach button for context.
- Receives focus automatically after launch. Esc blurs it (first press), then a second Esc within 400 ms triggers Take over only if SXCLAW holds custody; otherwise nothing.

### 10.7 Now tab (Inspector)

The Now tab answers "why", "what is it touching", and "what's next" in depth.

1. **Current step**: title and full rationale.
2. **Access Ledger**: everything this run has touched, grouped by kind (Files read, Files written, Apps controlled, Sites visited, Data sent off-device). Each row has its residency glyph and a count. Items written or sent carry a 2 px volt or iris left stripe. The group "Data sent off-device" always appears, even when empty ("Nothing has left this device"), because its emptiness is information.
3. **Next**: the next step's title and why, plus "Then 2 more steps".
4. **Run facts**: model, mode, agent profile, started at, tokens used (local runs show "on-device, no cost").

### 10.8 Approvals

Approvals are the most safety-critical interaction in the product.

**Approval Card** (full spec in 13.18), shown inline in the Step Track at the waiting step and mirrored at the top of the Now tab and in the Approvals tab:

- Amber header line "Needs your approval" with the Waiting Core (`core.s`).
- Title: the exact action in plain words: "Send an email to 14 recipients".
- Why: "Step 4 sends the weekly summary to the team list you named."
- Preview: the concrete payload. Email: recipients (first 3 plus "and 11 more"), subject, body preview. Files: the list of files to delete or overwrite. Command: the exact command in mono. Form: field names and values. Purchase: amount, merchant, card last 4.
- Consequence line with glyphs: "Outbound · Can't be undone · Leaves this device via Gmail".
- Buttons: **Approve** (primary; A, or Ctrl+Enter), **Edit** (E; makes the preview fields editable, then Approve edited), **Deny** (D; opens two choices: Skip this step, Stop the run).
- Scope checkbox under the buttons: "Don't ask again for this kind of action in this task". A second option, "in this workspace", appears only for non-destructive kinds.

**Rules**

- Approve is never pre-focused if the user is typing somewhere; a key hint shows instead.
- Keyboard shortcuts A, E, D work only when the card has focus, to prevent accidental approval.
- When SXCLAW is in the background, the Custody Pill expands to a compact approval (title, consequence line, Approve, Review), and a system notification appears with the same title. Clicking the notification focuses SXCLAW at the card.
- Approvals never time out into approval. An unattended approval waits indefinitely. After 10 minutes the Custody Pill shrinks back to reduce distraction, keeping its amber dot.

### 10.9 Completion, failure, and the hand-back

**Completed run** (T13): the Steer Bar area becomes the **Completion Summary**, 100% of the Live Surface width up to 760 px, anchored to the bottom and rising to show:

- "Done in 6m 12s" with `core.s` Sealed, and the outcome in `type.body.l` (the agent's final answer, rendered Markdown, capped at 6 lines with "Show all").
- **Outputs tray**: file chips with Open, Reveal in folder, Copy path; text outputs with Copy.
- **What changed**: counts that act as timeline filters ("14 files moved · 1 email sent · 2 forms submitted"). Clicking one filters the Step Track and Scrubber to those actions.
- Actions: Re-run, Save as automation, Share summary (copies Markdown).
- Under it, the Follow-up Composer ("Ask a follow-up or give the next task"), which launches into the same task as a new run.

**Failed run**: the Summary area shows "Stopped at step 4 of 6" with the Error Core, what happened in one sentence, what was completed (with counts), what was not, and actions: Retry step, Retry from last checkpoint, Edit plan, Open log. Technical details stay behind "Show details" (14.3).

**Stopped by the user**: "Stopped by you at step 3 of 6" with the same completed and not-completed lists and Resume from here.

**The hand-back**: at completion, failure, or stop, if SXCLAW held custody it releases it with the Custody Frame's seal fade (3.6) and the Spine returns to Ready. A polite live-region announcement says "SXCLAW finished and returned control".

### 10.10 Summary layout (task not running)

When a task has no live run, the Task screen shows the Summary layout: header (objective, state, last run time, Re-run), Outcome and Outputs tray, then the last run's Step Track (collapsed steps) on the left and the Live Surface in Replay mode on the right, with the Scrubber at the end of the run. Older runs are in the Inspector Overview tab.

### 10.11 States, loading, errors

| Condition | Behaviour |
| --- | --- |
| Run starting, no plan yet | Core Thinking. Step Track shows 3 skeleton step rows with the Sheen after 300 ms. Live Surface shows "Preparing" with the capability glyphs it expects to use, each lighting as its tool connects (tool-preparing loader, 14.2). |
| Plan streaming | Steps appear one by one (T8). |
| Ask mode | No Live Surface. The Stage shows the answer as a reading column with sources, and the Step Track shows only read actions. Mission Control's Scrubber is hidden. |
| Plan mode waiting for plan approval | The plan appears as editable steps: drag handles to reorder, inline edit of titles, remove buttons, "Add step". A sticky footer: Run this plan (primary), Discard. |
| Screen stream lost | The Screen view shows the last frame dimmed to 40% with "Live view paused: reconnecting" and a tick bar. The run continues. |
| Action failed but the agent is recovering | The failed Action Row turns red, and the next row shows "Retrying with a different approach" in iris (Thinking). No global error. |
| Run failed | 10.9 failed state. |
| Agent runtime crashed | Error panel replaces the Live Surface: "SXCLAW's agent process stopped unexpectedly. Your files are at the last checkpoint." Restart agent (primary), Show details. Custody is released immediately and visibly. |

### 10.12 Responsive

| Width | Change |
| --- | --- |
| 1180 to 1439 | Inspector closes by default in Mission Control (Now tab content moves into a collapsible panel at the top of the Step Track). Step Track 320 px. |
| 1440 to 2559 | Reference layout. |
| 2560 and wider | A third column appears between the Live Surface and Inspector: the Detail column (420 px) showing the selected action's before and after screenshots and raw input and output, so the Inspector can keep the Now tab. |
| Height under 800 | Scrubber shrinks to 32 px, Run Header to 48 px. |

### 10.13 Keyboard

| Key | Action |
| --- | --- |
| Ctrl+Shift+. | Pause or resume (global while a run is live) |
| Space (Stage focused, not in an input) | Pause or resume |
| Ctrl+. | Stop the run (asks to confirm only if a destructive action is in progress) |
| Esc twice within 400 ms | Take over: pause and give the user custody |
| Ctrl+Enter (while user has custody) | Hand control back and resume |
| J and K | Next and previous step |
| Shift+J and Shift+K | Next and previous action |
| Enter on a step | Expand or collapse it |
| A, E, D (Approval Card focused) | Approve, Edit, Deny |
| L | Jump to live (Step Track and Scrubber) |
| Left and Right (Scrubber focused) | Previous and next action |
| 1 to 5 (Live Surface focused) | Switch view |
| F | Toggle Follow live |
| Ctrl+/ | Focus the Steer Bar |

### 10.14 Accessibility

- The Step Track is a `tree`: steps are tree items, actions are nested tree items. Arrow keys follow the ARIA tree pattern.
- New committed actions are not announced one by one (too noisy). Instead, a polite live region announces step changes ("Step 3 of 6 started: Fill the expense form") and every approval request (assertive).
- The Live Surface's Screen view is `role="img"` with a live text alternative: the target line ("Clicking Submit expense in Chrome").
- Strike Marks have `aria-label="Changed the system"` on their rows' description text, so screen-reader users know which actions had effects.

### 10.15 Implementation notes

- The run is a pure projection of the event stream (16.3). The UI never infers state from timing. Replay works by rebuilding the projection up to the chosen event.
- Events flow: agent runtime to main process (IPC) to renderer buffer, flushed once per animation frame into the run store.
- Screenshots per action are stored by the runtime as files; the renderer receives paths and loads thumbnails through the image worker.
- The Strike is triggered from `action.committed`, not from `action.completed`, so the flash coincides with the real-world change.

## 11. Screens: Tasks, Computer, Files, Context, Workspaces, Skills, Models, Agents, Automations, Settings

Every screen in this section lives inside the shell (section 8), uses the shared row behaviour (13.1), and uses the state patterns in section 14. Each screen is specified with the same 18 points so nothing is left to guess. Shared anatomy is defined once in 11.0 and not repeated.

### 11.0 Shared screen anatomy

| Part | Specification |
| --- | --- |
| Screen header | 56 px tall. Title in `type.title.l`, `text.primary`. Item count right after the title in `type.mono.s`, `text.tertiary`, 8 px gap. Right-aligned: one primary action (`control.m` button, 13.2) and one overflow icon button (13.3). The header scrolls away with the content. |
| Toolbar | 40 px, directly under the header. Left: view tabs (13.17, pill variant) with counts, then filter chips (13.28). Right: inline filter field 240 px (`control.m`; Ctrl+F focuses it), sort menu, group-by menu, and a view toggle where the screen has two views. When content scrolls under it, the toolbar sticks at `z.sticky` on `surface.stage` and a 1 px `line.subtle` bottom border fades in over 140 ms. |
| Content | Rows sit directly on the Stage; a list is never wrapped in a card. Stage padding follows 8.2. Group headers are 28 px, `type.caps.xs`, `text.tertiary`, sticky under the toolbar. |
| Selection | Single click selects the row and, if the Inspector is open, shows it there (T24). Double-click or Enter opens it full. Ctrl+click toggles, Shift+click selects a range, X toggles the focused row. |
| Bulk bar | Appears when two or more rows are selected: 44 px tall, centred at the bottom of the Stage 16 px above the Spine, `surface.elevated`, `radius.l`, `shadow.e3`. Shows "3 selected", the bulk actions, and Clear (Esc). Enters y 12 to 0 plus opacity with `spring.snappy`; exits in 140 ms. |
| Screen entry | T1. Rows stagger per 6.6: 24 ms per row for the first 8 (y 6 to 0, opacity); later rows arrive with row 8. |
| Live reordering | Rows never move under the pointer. While the pointer is inside a list or a row has keyboard focus, incoming reorders are held and a 24 px pill "3 updates" appears at the top of the list. Clicking it, or leaving the list for 1.5 s, applies them with `spring.layout`. State changes inside a row (Core, counters) still update live. |
| Loading | Skeleton rows (T23) only after 300 ms. Skeleton rows match the real row height and show 2 or 3 bars at 40%, 25%, and 12% width in `surface.pressed`. |
| Empty and error | Empty State Block (13.34) and Error Panel (13.35), placed where the first row would be, left-aligned to the grid. |

### 11.1 Tasks

Tasks is the ledger of everything SXCLAW has done or will do in the workspace. History is not a separate destination: it is the Done and All views.

| # | Point | Specification |
| --- | --- | --- |
| 1 | Purpose | Find, triage, and reopen any task: running, waiting, scheduled, done, or archived. |
| 2 | User goal | "What needs me?", "What is running?", "Find the task where it renamed my invoices last Tuesday." |
| 3 | Information architecture | Views (tabs): Active, Needs you, Scheduled, Done, All, Archived. Scope: this workspace (default) or All workspaces (toolbar toggle; adds the workspace dot column). Filters: state, capability class, model, residency ("On-device only" or "Used cloud"), has outputs, had errors, date range. Group by: state (default in Active), date (default in Done and All: Today, Yesterday, This week, Earlier), or none. |
| 4 | Layout | Header "Tasks" with New task (Ctrl+N). Toolbar per 11.0 with a List and Board toggle. List view: full-width two-line Task Rows (13.11) at `--row-2`. Board view: four columns (Queued, Running, Needs you, Done today), each 280 to 360 px wide, holding Task Cards (13.12) with 12 px gaps; the board scrolls horizontally if the Stage is too narrow. The Inspector, when open, shows the selected task with tabs Overview, Outputs, Files, Messages, Log. |
| 5 | Components | Task Row (13.11), Task Card (13.12), Tabs (13.17), Chips (13.28), Dropdown (13.16), Context menu (13.15), Core at `core.s`, Progress tick bar (13.20), Empty State Block (13.34), Error Panel (13.35), Bulk bar (11.0). |
| 6 | Interaction | Click selects; Enter opens the task (Mission Control if a run is live, Summary otherwise). Row hover actions: Pause and Stop (running), Review (needs you), Re-run and Open outputs (done), More. Bulk actions: Archive, Re-run, Export (JSON or Markdown report), Delete (moves to Archived; permanent delete only from Archived, with confirmation). Cards cannot be dragged between board columns, because the agent owns task state. Dragging a task onto the Composer attaches it as context. |
| 7 | Animation | A state change inside a row morphs its Core per 6.8 and cross-fades the second line (T24 timing). A row that changes group moves with a shared layout animation (`spring.layout`), subject to the live-reordering hold in 11.0. A finishing run shows the Seal in the row's Core only; the row background never flashes. Switching views cross-fades the list in 140 ms while the tab indicator slides with `spring.snappy`. List to Board: rows and cards share `layoutId=task-{id}`, so each task visibly travels into its column (`spring.layout`, at most 40 animated items; the rest fade). |
| 8 | Hover | T17 on rows and cards. Hover actions fade in over 80 ms and replace the metadata they cover. Cards never lift or scale; they only fade in the `shadow.e2` pseudo-element over 140 ms. |
| 9 | Focus | Inset focus ring on rows (5.7). Focus follows J and K and scrolls the row into view with a 64 px margin. |
| 10 | Loading | 8 skeleton rows after 300 ms. Tab counts show a 6-tick travelling segment until known. |
| 11 | Empty | Active: "Nothing is running. Tasks you launch appear here while they work." with New task, Ctrl+N. Needs you: "Nothing needs you. Approvals and questions from running tasks land here." Scheduled: "No scheduled tasks. Automations and the Run later option create them." with Open Automations. Done: "Finished tasks and their outputs are kept here." Archived: "Archived tasks are kept for 90 days, then deleted." Filters with no match: "No tasks match these filters." with Clear filters. |
| 12 | Error | Task database locked or corrupt: Error Panel "Couldn't load tasks. The task database is locked by another SXCLAW window." with Retry and Show details. A row that fails to load one field shows an em dash in that column, never a per-row error. |
| 13 | Responsive | Under 1280 px: the model and duration columns hide and capability glyphs show at most 2. 1920 px and wider: an extra column shows the latest output's file name. Board view under 1280 px shows three columns; Done today moves into a tab. |
| 14 | Keyboard | J and K move, Enter opens, Space previews in the Inspector, X selects, Shift+X selects a range, E archives, Ctrl+R retries a failed task, Ctrl+Shift+R re-runs, \[ and \] switch to the previous and next view, V toggles List and Board, Ctrl+F filters, Esc clears the selection. |
| 15 | Accessibility | The list is a `grid` with `aria-rowcount` (it is virtualised). Each row's accessible name is title, state, and time ("Rename invoices, completed, 2 hours ago"). Tab counts are part of the tab labels. The "3 updates" pill is announced politely. |
| 16 | Visual hierarchy | Needs-you counts (amber) first, then running Cores, then titles. Metadata is `text.tertiary` mono and never competes. |
| 17 | Rationale | A task is a unit of delegated work with outcomes, not a chat. The ledger lets the user audit, re-run, and prove what the agent did. |
| 18 | Implementation notes | Query tasks through the search worker with a filter object `{view, scope, filters, groupBy, sort}`; results stream in pages of 200. Rows use TanStack Virtual. Each row subscribes to its task by id with a selector, so a live update re-renders only that row. |

### 11.2 Computer

The Computer screen is the control room for computer access: who controls the machine, what the agent may see and touch, and the safety rules. Custody visuals are defined in 3.6; this screen shows them at their largest.

**Layout, top to bottom** (content column 960 px maximum, left-aligned to the grid):

1. **Custody Header**, 128 px. Left: the custody glyph at 48 px in a 72 px `surface.raised` well with `radius.l`. Middle: the state title in `type.title.l` ("Ready", "SXCLAW has control", "You have control", "Paused", "Needs permission", "Computer access is off", "Access denied"), a one-line explanation in `text.secondary` ("SXCLAW can use your mouse and keyboard when a task needs it. In Research it asks first."), and the controlling task as a link when there is one. Right: the primary control for the state. Off: Turn on (primary). Ready: Turn off (secondary). Agent controlling: Pause (secondary) and Take over (primary, with the Esc Esc hint). User controlling: Hand back (primary, Ctrl+Enter). Paused: Resume and Stop.
2. **Displays.** One tile per display, laid out in the operating system's arrangement and scaled so the whole arrangement is 200 px tall. Each tile shows the last agent capture as a thumbnail (never a live feed unless "Live preview" is switched on), the display name and resolution in `type.mono.xs`, and a checkbox "SXCLAW may control this display". A tile under agent control shows a miniature Custody Frame (1 px lines, 8 px brackets) that runs the same appear sequence as 3.6.
3. **Access scope** for this workspace: a three-position segmented control in the Mode Switch style (13.7): Off, Ask first (default), Allowed during runs. Under it, "Always ask before" checkboxes: typing into password fields (locked on), purchases and payments (locked on), sending messages, deleting files, changing system settings, installing software.
4. **App access** table (13.32): app icon from the OS, app name, access level dropdown (Not allowed, Ask each time, Allowed during runs), last used (mono, relative), and a residency glyph showing whether screenshots of this app may be sent to a cloud model. Password managers, banking apps detected by name, and the system keychain default to Not allowed and are hidden from the agent's captures: their window regions are blacked out before a capture leaves the capture process.
5. **Safety** rows with toggles (13.31):
   - **Pause when I touch the mouse or keyboard** (default on). If the user moves the pointer more than 8 px or presses any key while SXCLAW has custody, the run pauses within 100 ms, custody passes to the user, and a toast says "Paused because you used the keyboard. Hand back with Ctrl+Enter." SXCLAW's own injected input is tagged and excluded.
   - **Show each action before it happens** (default on in Ask first): the Strike Reticle appears 250 ms before each click or keystroke so the user can see it and stop it. Off removes the lead time; the reticle still appears at commit.
   - **Minimum time between actions**: slider 0 to 1000 ms, default 150 ms, step 50.
   - **Hide sensitive fields from screenshots** (default on): password fields, and fields the accessibility APIs mark as sensitive, are blurred in captures.
   - **Stop shortcuts** (read-only): Ctrl+. stops, Esc Esc takes over, Ctrl+Shift+. pauses. These cannot be turned off.
6. **Operating system permissions**, one 52 px row per permission with a status glyph (seal tick, amber dot, or red cross) and one action. macOS: Accessibility, Screen Recording ("Relaunch needed after granting"), Input Monitoring (only for the touch-to-pause rule). Windows: UI Automation (no prompt), with the note that windows running as administrator cannot be controlled unless SXCLAW runs elevated. Linux: X11 works directly; Wayland uses the desktop portal for capture and input, and the desktop asks the user once per session.
7. **Control sessions**: the last 20 sessions as rows (start time, task, duration, action count, displays). Enter opens the run at that moment (`/tasks/:taskId/runs/:runId?at=`).

**Permission flow** (first use, or whenever the state is Needs permission). A 520 px modal (13.26) titled "Let SXCLAW use this computer" lists the required OS permissions, each with Open settings. While the modal is open the app polls permission status every 1 s. A granted row cross-fades its amber dot to a seal tick over 220 ms with a Strike Mark micro-draw (3 strokes, 60 ms apart). When all are granted, the primary button changes from "Waiting for permissions" (disabled, with a 12-tick travelling segment) to Continue. If the OS requires a relaunch, the button reads "Relaunch SXCLAW".

| # | Point | Specification |
| --- | --- | --- |
| 1 | Purpose | Grant, limit, observe, and revoke computer control. |
| 2 | User goal | "Is SXCLAW touching my computer right now? Can I stop it? What is it allowed to do?" answered within one second. |
| 3 | Information architecture | Custody (global, live), then Displays, Access scope (workspace), App access (workspace), Safety (global), OS permissions (global), Control sessions (global history). |
| 4 | Layout | As listed above, sections 32 px apart. Inspector tabs: Session (details of a selected session) and App (details of a selected app). |
| 5 | Components | Custody glyph and Custody Pill (13.30), segmented control (13.7 style), Table (13.32), Toggles and slider (13.31), Modal (13.26), Toast (13.21), Tick bar (13.20). |
| 6 | Interaction | Turning access on from Off asks once per workspace with a popover "Turn on computer access for Research?" (Turn on, Cancel). Revoke all (overflow menu) immediately ends custody for every run, pauses those runs, and sets the scope to Off. |
| 7 | Animation | T26 when custody starts. The large glyph morphs between states: the monitor outline stays, its inner mark cross-fades in 140 ms, and its colour transitions over 220 ms. The header title rolls (old text y 0 to -8 and out, new text y 8 to 0 and in, 180 ms), the same pattern as T25. Display tile frames use the 3.6 sequence. |
| 8 | Hover | Display tiles show "Identify", which flashes a numbered badge on that physical display for 1.2 s through its overlay window. |
| 9 | Focus | Standard. When the screen is opened from the Spine, focus lands on the primary control. |
| 10 | Loading | Display arrangement and permission status normally load in under 100 ms; if slower, tiles show skeleton rectangles and permission rows show a 12-tick travelling segment labelled "Checking". The Computer connecting pattern (14.2) applies while the agent runtime starts. |
| 11 | Empty | No sessions yet: "When SXCLAW controls your computer, each session is recorded here so you can replay it." |
| 12 | Error | OS denied: the Custody Header shows Access denied (red glyph), the explanation names the missing permission, and the primary button opens that exact OS settings page. Agent runtime crash during control: custody ends with the Denied flash and the run fails with "Computer control stopped unexpectedly" plus Show details. |
| 13 | Responsive | Under 1280 px: the display arrangement scales to 160 px tall and App access hides its last-used column. 1920 px and wider: Safety and OS permissions move to a second column beside App access. |
| 14 | Keyboard | Ctrl+3 opens the screen. Ctrl+Shift+X toggles computer access (turning on asks to confirm). Ctrl+Shift+. pauses, Ctrl+. stops, Esc Esc takes over, Ctrl+Enter hands back. |
| 15 | Accessibility | Custody changes are announced assertively ("SXCLAW has control of your computer", "You have control"). Custody is always shown by glyph shape, colour, and text together. Display tiles are named, for example "Display 1, 2560 by 1440, primary, SXCLAW may control". |
| 16 | Visual hierarchy | Custody state first (the largest glyph on any screen), then displays, then rules. |
| 17 | Rationale | Trust comes from seeing and stopping. The screen makes control legible and revocable before it makes it configurable. |
| 18 | Implementation notes | Custody is owned by the main process as the single source of truth and pushed to every window and overlay over IPC; the renderer never infers custody from run state. Physical-input detection runs in the main process through a native input hook (for example uiohook-napi), with injected events excluded by tag. |

### 11.3 Files and Context

**Files** shows what SXCLAW can read and write in this workspace. **Context** holds what SXCLAW should know and follow. Both are workspace-scoped.

**Files layout.** Header "Files" with Add folder. Toolbar: path breadcrumb, filter field, view toggle (List, Columns). Inside the Stage on the left, the Folder Scope list (240 px) of added folders, each row showing the folder glyph, name, access chip (Read, or Read and write), index state (tick bar and percentage while indexing, file count when done), and residency glyph (on-device; it shows cloud only if this workspace allows file contents to be sent to cloud models). On the right, File Items (13.24) for the selected folder in a virtualised list with columns: name, kind glyph, size (mono), modified (mono), used by (count of tasks that read or wrote it), and an agent access stripe on the left edge (2 px: signal for read, volt for read and write, none for excluded). Selecting a file opens the Inspector tabs Preview, Details, Used by.

**Files behaviour**

- Add folder opens the OS folder picker, then a popover to choose Read or Read and write, plus exclusions as glob patterns, prefilled with `node_modules`, `.git`, `*.key`, and `*.pem`.
- Indexing runs in the utility process. The Rail Files item shows a 12-tick bar while indexing; the folder row shows "Indexing 4,210 of 12,800" with a tick bar. Indexing never blocks use: search returns partial results with the note "Still indexing 3 folders".
- Dragging a file from Files onto the Composer attaches it (T27). Right-click offers Open, Reveal in Finder or Explorer, Attach to new task, Exclude from SXCLAW, and Copy path.
- Files the agent wrote show a volt dot; hovering names the task, and clicking goes to that exact action in the run.

**Context layout.** Header "Context" with New item. Toolbar tabs: All, Instructions, Facts, Notes, Memories. Two-line rows: kind glyph, title, first line of content, scope (This workspace, or Pinned to an agent profile), last used by a run (relative), and a toggle "Used by SXCLAW". Selecting an item opens it in the Inspector for editing with a markdown editor (13.4, multiline). Memories are proposed by the agent after runs ("Remember that invoices are named INV-yyyy-nnn?") and carry an amber Proposed chip until accepted or dismissed. Nothing is remembered silently.

| # | Point | Specification |
| --- | --- | --- |
| 1 | Purpose | Files: define and inspect the agent's reach into the file system. Context: define what the agent knows and follows. |
| 2 | User goal | "Can it see this folder?", "What did it change?", "Make it always follow our naming rules." |
| 3 | Information architecture | Files: folders, then files, then each file's history. Context: kinds (Instructions, Facts, Notes, Memories), each item with a scope and an enabled state. |
| 4 | Layout | As described. Both use the 11.0 anatomy; Files adds the 240 px Folder Scope list inside the Stage. |
| 5 | Components | File Item (13.24), Table (13.32), Chips (13.28), Toggle (13.31), Tick bar (13.20), Context menu (13.15), Inputs (13.4). |
| 6 | Interaction | As described. Context items can be dragged onto the Composer or inserted with `@`. On a focused proposed memory, A accepts and D dismisses. |
| 7 | Animation | Indexing tick bars fill tick by tick (each tick fades in over 80 ms). A folder's file count rolls digit by digit (3.7). A proposed memory enters like T15 at row scale, without the amber glow. |
| 8 | Hover | T17. File rows show a quick-look button. |
| 9 | Focus | Standard inset focus. |
| 10 | Loading | Files indexing pattern (14.2). Folder lists load instantly from the index; previews show Skeleton Sheen after 300 ms. |
| 11 | Empty | Files: "SXCLAW can only read folders you add here." with Add folder. Context: "Add instructions and facts SXCLAW should always use in Research." with New item. |
| 12 | Error | Folder moved or missing: the row shows a red glyph and "Folder not found" with Locate and Remove. OS denied access: "SXCLAW can't read this folder. Grant access in system settings or choose another folder." |
| 13 | Responsive | Under 1280 px the Folder Scope list collapses into a dropdown in the toolbar. |
| 14 | Keyboard | Ctrl+4 Files, Ctrl+5 Context, J and K move, Enter opens, Space quick look, Ctrl+Shift+A attaches the selection to the Composer, Delete excludes (Files) or deletes after confirmation (Context). |
| 15 | Accessibility | Access level is always text plus stripe. Indexing progress is a `progressbar` with value text such as "4,210 of 12,800 files". |
| 16 | Visual hierarchy | Access level and what the agent touched outrank file metadata. |
| 17 | Rationale | Local-first means explicit scope. The user sees the boundary instead of trusting a promise. |
| 18 | Implementation notes | The index and file watcher live in the utility process; the renderer queries over IPC with pagination. Previews render in the text worker (markdown, code) or through `createImageBitmap` (images). |

### 11.4 Workspaces and the Workspace Switcher

A workspace is an environment: its folders, apps, context, permissions, defaults, tint, and tasks. Switching workspace must feel like changing rooms, not changing a dropdown value.

**The Workspace Switcher** opens from the Top Chrome workspace button or Ctrl+Shift+W. It is a 560 px panel anchored under the button, `surface.elevated`, `radius.l`, `shadow.e3`, at most 480 px tall.

- Top: a filter field "Switch workspace", focused on open.
- One 52 px two-line row per workspace: 10 px tint dot, name in `type.label.m`, and a second line in `text.tertiary` with the folder count, a residency word (On-device or Hybrid), and last active time. Right side: running count (volt), needs-you count (amber), and the key hint for the first eight (Ctrl+Shift+1 to Ctrl+Shift+8).
- The active workspace row carries the 2 px volt indicator bar and a check glyph.
- Footer: New workspace and Manage workspaces (opens `/workspaces`).
- **Tint preview.** Hovering or arrowing onto a row shifts the State Light's neutral layer 30% toward that workspace's tint over 220 ms, and back if the selection moves away. The room's light hints at the destination before the user commits.

**The switch choreography** (T20 in full):

| Time | What happens |
| --- | --- |
| 0 ms | User presses Enter. The switcher exits: opacity 0, scale 0.98, 140 ms, `ease.exit`. |
| 0 to 160 ms | Stage content exits: opacity to 0, scale 0.99, `ease.exit`. Rail workspace-group items fade to 40%. |
| 60 to 420 ms | The Top Chrome dot runs the mini aperture shutter: three arcs close over the dot (180 ms, `ease.inOut`), the dot recolours while closed, and the arcs open (180 ms). |
| 160 ms | Data swap: the store switches workspace in one transaction. The route keeps its destination (Tasks stays Tasks). |
| 160 to 1060 ms | The State Light neutral layer cross-fades to the new tint (900 ms, `ease.inOut`). |
| 180 ms onward | New content enters with T1 timing, rows staggered per 6.6. The Rail workspace-group label rolls to the new name (the T25 text roll). |
| About 520 ms | The switch feels complete. Runs in other workspaces keep running; the Spine's run count stays global. |

**Workspace overview** (`/workspaces`). Header "Workspaces" with New workspace. Workspace rows (52 px): tint, name, folder count, default agent, default model, computer scope (glyph and word), running and waiting counts, last active. Selecting a workspace shows it in the Inspector with tabs General (name, tint picker), Folders, Apps, Permissions, Defaults (agent profile, model, mode), and Danger (archive, delete).

**New workspace** is a 600 px modal (13.26) with four short sections in one view, not a multi-page wizard: Name and tint; Folders (add, access level); Permission policy preset; Defaults. The presets:

| Preset | Read files | Write or modify files | Delete files | Send messages | Terminal commands | Purchases | Computer control |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Careful | Allow | Ask | Always ask | Always ask | Always ask | Always ask | Ask first |
| Balanced (default) | Allow | Allow in chosen folders | Always ask | Always ask | Ask | Always ask | Ask first |
| Trusted | Allow | Allow | Ask | Ask | Allow inside the sandbox folder | Always ask | Allowed during runs |

Purchases and typing into password fields can never be set to Allow, in any preset or mode.

| # | Point | Specification |
| --- | --- | --- |
| 1 | Purpose | Keep environments separate and move between them fluidly. |
| 2 | User goal | "Move from my Research room to my Finance room" with no reconfiguration. |
| 3 | Information architecture | A workspace owns folders, apps, context, permissions, defaults, and tasks. Skills, agents, and models are global but enabled or defaulted per workspace. |
| 4 | Layout | Switcher panel, overview list with Inspector, and the New workspace modal, as above. |
| 5 | Components | Workspace Selector (13.9), rows, Modal (13.26), Tint picker (the 8 tints from 5.1 as 24 px circles with a check glyph on the chosen one), Table (13.32). |
| 6 | Interaction | Type to filter, Enter switches, Ctrl+Shift+1 to 8 switch directly from anywhere. Dropping a task onto a workspace row in the switcher moves the task (confirmation if it is running). |
| 7 | Animation | T20 as above, plus the tint preview on hover. After Create in New workspace, the modal exits and the switch choreography runs into the new workspace. |
| 8 | Hover | T17 on rows, plus the tint preview. |
| 9 | Focus | The filter field on open. Arrow keys move the selection while focus stays in the field (combobox pattern). |
| 10 | Loading | Workspace loading pattern (14.2): if the swap takes longer than 300 ms, the Top Chrome dot's shutter holds closed and its arcs rotate slowly (one turn per 1.2 s) until data is ready; the Stage shows skeletons. |
| 11 | Empty | Only one workspace: the switcher lists it plus the hint "Workspaces keep folders, context, and permissions separate. Create one for each area of work." |
| 12 | Error | A workspace's folders are unavailable (external drive unplugged): its row shows an amber glyph with "2 folders offline". Switching still works and the Files screen explains. |
| 13 | Responsive | The switcher stays 560 px at every supported width. The overview hides the default-model and computer columns under 1280 px. |
| 14 | Keyboard | Ctrl+Shift+W opens, Up and Down move, Enter switches, Esc closes, Ctrl+Shift+1 to 8 switch directly. |
| 15 | Accessibility | The switcher is a `dialog` containing a `combobox` and a `listbox`. Each switch is announced: "Switched to Finance workspace". The tint is never the only identifier; the name is always shown. |
| 16 | Visual hierarchy | Name and live counts first, metadata second. |
| 17 | Rationale | An environment changes context wholesale. The tint changing the room's light builds spatial memory without adding chrome. |
| 18 | Implementation notes | The swap is a single store transaction; route components read `activeWorkspaceId` through selectors. Pre-fetch the first page of tasks for a workspace after its switcher row has been hovered for 150 ms. |

### 11.5 Skills: the capability library

Skills are the agent's abilities. They are shown as modules seated in sockets, organised by Capability Class, and built to stay orderly at hundreds of entries. They are never shown as app-store cards.

**Capability Classes.** A fixed list; each class has a custom glyph (13.23) and every skill belongs to exactly one: Files, Documents, Spreadsheets, Browser, Email and messaging, Calendar, Code and terminal, System and apps, Media, Data and analysis, Integrations, Custom.

**Layout.** Header "Skills" with New skill and an overflow containing Install from file. Toolbar tabs: Installed, Available, Updates (count). Filters: permission (Reads files, Writes files, Network, Computer control, Sends messages), source (Built-in, Verified, Community, Yours), residency (Runs on-device, Uses cloud), and Enabled in this workspace. Inside the Stage, the **Class Index** sits on the left (200 px): one 30 px row per class with its glyph, name, and "enabled of installed" count in mono ("7/9"); clicking a class scrolls the list to it. On the right, the **Capability List** is grouped by class with sticky 28 px class headers. A "Recently used" group of 5 sits above the first class.

**Capability Row** (full component spec in 13.25), 52 px, two lines:

| Part | Specification |
| --- | --- |
| Module socket | 32 x 32 px square, `radius.s`, `surface.input` fill, 1 px `line.default` border, the 16 px class glyph centred. On the socket's right edge, the **Power Rail**: 3 vertical ticks, 2 x 6 px each, 2 px apart. All 3 lit in `state.ready` when enabled in this workspace; 1 lit in `text.tertiary` when installed but disabled here; none when not installed. |
| Name line | Name in `type.label.m`, then the version in `type.mono.xs` `text.tertiary`. |
| Description line | One line, `type.body.s`, `text.secondary`, ellipsis. |
| Permission marks | Up to 4 glyphs at 12 px in `text.tertiary`: file read, file write, network, computer control, sends messages. Each has a tooltip in plain language. |
| Residency | 12 px residency glyph (3.7). |
| Source | "Built-in", "Verified", "Community", or "Yours" in `type.label.s`, `text.tertiary`. No coloured badges. |
| Usage | "42 runs in 30 days" in `type.mono.s`. Hidden under 1440 px. |
| Control | Toggle (13.31): enabled in this workspace. In the Available tab, an Install button replaces it. |

**Seating microinteraction.** Turning a skill on: the class glyph slides x -3 to 0 into the socket (`spring.snappy`); the Power Rail ticks light from bottom to top, 40 ms apart, each fading in over 80 ms; the socket border steps to `line.strong` and back to `line.default` over 320 ms. Turning it off: the ticks go out from top to bottom, 30 ms apart. Reduced motion: instant change.

**Install flow.** Install opens the Permission Review modal (520 px, 13.26): skill name, publisher, and verification state; "This skill can" followed by each permission in plain language with its residency glyph ("Read files in folders you allow", "Send data to api.example.com"); every network destination listed by domain; "Enable in" workspace checkboxes; Install as the primary button. During install the row shows a tick bar through three labelled phases: Downloading, Verifying signature, Unpacking. Then the seating microinteraction plays. A skill update that requests a new permission never installs silently: the Updates tab shows "Wants a new permission: network access to api.example.com" in `state.waiting` text, and Update opens the same review modal.

**Skill detail.** Selecting a skill opens the Inspector tabs About (description, example invocations, its `/` command, version history), Permissions (each permission, narrowed where possible, for example to specific folders or domains), Settings (the skill's parameters, rendered from its JSON schema into standard controls), and Usage (runs in the last 30 days, median duration, failure rate).

**Authoring** (`/skills/:skillId` for skills marked Yours, and `/skills/new`). Two columns. Left, the form in the reading column: Name, Slash command, Class, Description, Instructions (markdown editor), Parameters (a row builder: name, type, required, default), Permissions requested, Tools allowed. Right (360 px): the Test panel with the parameter fields and Run test, which runs the skill in Ask mode, or in a sandbox folder when it writes files, and streams a compact Step Track inline. Saving creates a new version.

| # | Point | Specification |
| --- | --- | --- |
| 1 | Purpose | Browse, enable, install, review, and author the agent's capabilities. |
| 2 | User goal | "Can SXCLAW do this?", "What can this skill touch?", "Turn on spreadsheet skills for Finance only." |
| 3 | Information architecture | Class, then skill, then permissions, settings, and usage. Installed is global; enabled is per workspace. |
| 4 | Layout | Class Index (200 px) plus the grouped Capability List; the Inspector shows details; authoring is a full Stage page. |
| 5 | Components | Capability Row (13.25), Toggle (13.31), Tabs (13.17), Chips (13.28), Modal (13.26), Tick bar (13.20), Inputs (13.4). |
| 6 | Interaction | The toggle enables per workspace. Enter opens details; Ctrl+Enter on a skill inserts its `/` command into the Composer. Shift+click on toggles applies to a range. |
| 7 | Animation | Seating on enable, as above. A Class Index click scrolls smoothly (at most 400 ms), then the class header's text steps from `text.tertiary` to `text.primary` and back over 600 ms. |
| 8 | Hover | T17. Permission-mark tooltips follow the 6.10 tooltip timing. |
| 9 | Focus | Standard inset focus. Space toggles the focused skill. |
| 10 | Loading | Available tab: skeleton rows after 300 ms. Installs show phase-labelled tick bars. |
| 11 | Empty | Updates: "All skills are up to date." Custom class with nothing in it: "Skills you create appear here." with New skill. Filters with no match: "No skills match. Try another class or clear filters." |
| 12 | Error | Invalid signature: install stops with "This skill's signature doesn't match its publisher. It was not installed." and Show details. A skill that fails to load at startup shows a red Power Rail tick and "Failed to load" with Show details and Disable. |
| 13 | Responsive | Under 1280 px the Class Index becomes a toolbar dropdown and Usage hides. 1920 px and wider: the Test panel is always visible while authoring. |
| 14 | Keyboard | Ctrl+7 opens. J and K move, Enter opens, Space toggles, Ctrl+Enter inserts the command, Ctrl+F filters, Alt+Up and Alt+Down jump between classes. |
| 15 | Accessibility | The toggle's accessible name includes the skill and workspace ("Enable Spreadsheet cleaner in Finance"). The Power Rail is `aria-hidden`; the state lives in the toggle. |
| 16 | Visual hierarchy | Name and enablement first, permissions second, source and usage last. |
| 17 | Rationale | Capabilities are powers with boundaries. Sockets and power ticks read as "installed into the agent", and permission marks keep every boundary visible. |
| 18 | Implementation notes | Skills load from a manifest (name, class, version, permissions, parameter schema, entry point). The list is virtualised; fuzzy search over name, description, and command runs in the search worker. Permission enforcement lives in the agent runtime, never in the UI. |

### 11.6 Models

Models is where the user connects providers, runs local models, sets defaults, and sees exactly where compute happens: GPU or CPU, on-device or cloud. The Model Selector (13.8) is how users pick a model in context; this screen is for management.

**Layout, top to bottom**

1. **Role defaults** for this workspace (64 px): three Model Selector chips labelled REASONING (planning and replies), VISION (screen understanding), and EMBEDDINGS (file search). Beside Reasoning, a **fallback chain** of up to 2 more chips, drag-reorderable, joined by 12 px arrows: if the first is unreachable, the next is used and the Spine's model segment says so. At the right, the "Keep everything on-device" switch (the same setting as the Privacy popover).
2. **Local compute line** (44 px, an instrument readout in `type.mono.s`): GPU name, VRAM used and total with a 12-tick bar, backend ("CUDA 12.4", "Metal", "Vulkan", or "CPU AVX2"), system RAM used and total, and a status word (Idle, Generating). With no usable GPU: "No supported GPU. Local models run on the CPU."
3. **Provider sections.** Toolbar tabs: All, On-device, Cloud, Endpoints. Each provider has a 36 px header (provider glyph, name, connection dot and word, residency glyph, Manage), followed by its Model Rows.

**Model Row** (52 px, two lines):

| Part | Specification |
| --- | --- |
| Residency stripe | 2 px on the left edge: `residency.local` or `residency.cloud`. |
| Identity | Provider glyph (16 px), model name in `type.label.m`, and the variant or quantisation in `type.mono.xs` ("Q4\_K\_M"). |
| Capability chips | 20 px chips for Tools, Vision, Computer use, Reasoning, Long context; only those the model has; at most 4, then "+1". |
| Context window | `type.mono.s`, "128K". |
| Speed | Measured tokens per second at p50 with a 12-tick bar scaled to the fastest model measured on this machine, plus first-token latency p50 ("310 ms"). "Not measured" until first use or a benchmark. |
| Local placement (local only) | A badge in `type.label.s`: "GPU, CUDA", "GPU, Metal", "GPU, Vulkan", "Split: 24 of 32 layers on GPU", or "CPU, AVX2". Then memory in mono: "VRAM 5.2 GB, RAM 0.8 GB". |
| Load state (local only) | Not downloaded (Download with size), Downloading (tick bar, bytes, speed, Pause), Verifying (travelling segment), On disk (Load), Loading (12-tick bar filling as layers load), Loaded (volt state dot), Generating (the state dot runs the Executing pulse), Unloading. |
| Price (cloud only) | Input and output price per million tokens in mono, when known. |
| Right edge | "Default" label when it is a role default; overflow menu (Set as default, Benchmark, Unload, Remove). |

**Placement popover** (Load, or Placement in the overflow). "Run on": Auto (recommended), GPU, CPU. Under it, a plain-language decision line, for example "Fits in 8 GB of VRAM: all 32 layers on the GPU. About 38 tokens per second." An Advanced disclosure shows GPU layers (slider 0 to the model's layer count), Context length (4K to the model's maximum, each option with its memory estimate), and Keep loaded (5 minutes, 30 minutes, Always, Unload after each run).

**Auto placement rule** (implemented in the agent runtime, displayed by the UI): if the weights plus the KV cache for the chosen context fit in free VRAM minus 1 GB headroom, all layers go to the GPU. Otherwise the largest number of layers that fits goes to the GPU and the rest to the CPU. With no supported GPU, the model runs on the CPU with AVX2 (AVX-512 when present) using physical cores minus one. The UI never labels a model GPU when it is actually running on the CPU.

**Add endpoint** (the redesigned custom endpoint experience), a 560 px modal:

1. Fields: Name; API style (OpenAI-compatible, Anthropic Messages, Ollama, llama.cpp server, LM Studio, vLLM); Base URL; API key, stored in the OS keychain and never shown again after saving, with the line "Stored in Windows Credential Manager" (or macOS Keychain, or Secret Service on Linux); Headers under Advanced.
2. Residency is detected from the URL and shown, never asked. localhost, 127.0.0.1, or ::1 is On-device (cyan glyph). A private network address is Local network: it leaves this device, so it uses the cloud glyph, counts as egress, and is labelled "Local network". Anything else is Cloud.
3. Test connection runs five checks in sequence, each a 28 px row: Resolve host, Secure connection, Authenticate, List models, Sample reply. Each row goes pending (`text.tertiary` dot), running (3-tick travelling segment), then pass (seal tick plus time in mono) or fail (red cross plus the reason, for example "401: the key was rejected"). Each row stays in running for at least 100 ms so the sequence is readable. A non-local plain http URL passes Secure connection with an amber warning "Not encrypted".
4. On success the discovered models appear as a checklist to add, the first one preselected.

| # | Point | Specification |
| --- | --- | --- |
| 1 | Purpose | Connect models, place local models on GPU or CPU, set defaults and fallbacks, and show where compute and data go. |
| 2 | User goal | "Use my local model for private work and a cloud model for hard tasks", "Why is it slow?", "Is this running on my GPU?" |
| 3 | Information architecture | Role defaults, then local compute, then providers, then models. Endpoints are providers the user created. |
| 4 | Layout | As above; the Inspector shows a selected model with tabs Details, Capabilities, Usage. |
| 5 | Components | Model Selector (13.8), Model Row, Chips (13.28), Tick bars (13.20), Popover, Modal (13.26), Slider (13.31), Dropdown (13.16). |
| 6 | Interaction | Set as default from the row overflow or by dropping a row onto a role chip. Benchmark runs a 20-second standard prompt set and updates the speed columns. Downloads pause and resume. |
| 7 | Animation | T25 when a role default changes. Loading fills the 12-tick bar layer by layer. Speed values roll digits when a benchmark finishes. Test connection checks run their sequence as described. |
| 8 | Hover | T17. Hovering the placement badge shows the exact layer split and memory use. |
| 9 | Focus | Standard. The placement popover traps focus while open. |
| 10 | Loading | Model connecting pattern (14.2). Provider model lists show skeleton rows after 300 ms. |
| 11 | Empty | No providers: "SXCLAW needs at least one model. Download the on-device starter model or connect a provider." with Download starter model (showing its size) and Add provider. |
| 12 | Error | Unreachable provider: red dot and "Unreachable" in the header, rows dim to 60%, Retry and Show details. Out of VRAM while loading: "Not enough graphics memory. Load with 18 of 32 layers on the GPU instead?" with Load split and Load on CPU. Download checksum mismatch: deleted and retried once automatically, then an error with Retry. |
| 13 | Responsive | Under 1280 px: price and capability chips move to the second line; the local compute line wraps to two lines. 1920 px and wider: the Inspector opens by default on this screen. |
| 14 | Keyboard | Ctrl+9 opens. Ctrl+M opens the Model Selector anywhere. J and K move, Enter opens, D sets the focused model as the Reasoning default, Ctrl+F filters. |
| 15 | Accessibility | Placement and residency are always written in text. The speed bar's value text reads "38 tokens per second, fastest on this machine". |
| 16 | Visual hierarchy | Defaults and residency first, placement and speed second, price and details last. |
| 17 | Rationale | Local-first is only believable when the user can see the compute: GPU or CPU, the memory, and the bytes. |
| 18 | Implementation notes | Hardware and placement data come from the agent runtime over IPC once per second while this screen is visible, never faster. Keys are read and written only by the main process through the platform keychain; the renderer never holds a key. |

### 11.7 Agents

An Agent Profile is a saved configuration: instructions, default mode, model, allowed capabilities, and behaviour limits. Workspaces pick a default profile; the Composer can switch profile per task.

**List layout.** Header "Agents" with New profile. Rows (52 px): profile mark (two letters in `type.label.s` inside a 24 px `radius.s` square, `surface.raised`, 1 px `line.default`; the Core is never recoloured per profile, because Core colour means state), name, one-line description, default mode chip, model chip, capability class glyphs (up to 6), and the workspaces using it as tint dots. Built-in profiles are read-only and can be duplicated: General (default), Researcher (Browser, Documents, Data; no computer control), Operator (System and apps, computer control), Builder (Code and terminal, Files).

**Profile editor** (`/agents/:profileId`): the form in the reading column, and a Test panel (360 px) on the right at 1440 px and wider. Sections:

1. **Identity**: name, description, mark letters.
2. **Instructions**: markdown editor with a live token count in `type.mono.xs`.
3. **Defaults**: mode, model (Model Selector), computer access scope.
4. **Capabilities**: capability classes as tri-state checkboxes, each expandable to its skills.
5. **Behaviour**: Ask when unsure (Rarely, Sometimes, Often); maximum steps per run (default 40); maximum run time (default 30 minutes); cloud spending cap per run (default 1.00 in the user's currency, or No cap); "Always show the plan before acting" toggle.
6. **Outputs**: default output folder and file naming pattern.
7. **Test**: a compact Composer, fixed to Ask mode by default, streaming a compact Step Track into the panel.

Changes save automatically 500 ms after the last edit, with the Saved confirmation (11.9). The Inspector's History tab lists versions with Restore.

| # | Point | Specification |
| --- | --- | --- |
| 1 | Purpose | Define agent behaviour once and reuse it everywhere. |
| 2 | User goal | "A careful researcher that never touches my mouse", "An operator that fills forms fast." |
| 3 | Information architecture | Profile, then identity, instructions, defaults, capabilities, behaviour, outputs, test. |
| 4 | Layout | List plus Inspector; the editor is a full Stage page. |
| 5 | Components | Rows, Chips (13.28), Tri-state checkbox (13.31), Model Selector (13.8), Mode Switch (13.7), Inputs (13.4), Composer (13.5, compact variant). |
| 6 | Interaction | Duplicate a built-in to edit it. Assign to workspaces from the row menu. Deleting a profile in use asks which profile replaces it. |
| 7 | Animation | Editor section anchors scroll smoothly (at most 400 ms). Capability classes expand with FLIP height (`spring.layout`). The Test panel streams like Mission Control at reduced scale. |
| 8 | Hover | T17. |
| 9 | Focus | Standard; New profile focuses the first field. |
| 10 | Loading | Skeleton rows after 300 ms. |
| 11 | Empty | Only built-ins exist: a line under them, "Duplicate a profile to shape how SXCLAW works for a kind of task." |
| 12 | Error | Invalid limits (for example 0 steps) show inline field errors (13.4). A profile referencing a removed model shows an amber "Model not available" chip and falls back to the workspace default. |
| 13 | Responsive | Under 1440 px the Test panel becomes a tab at the top of the editor. |
| 14 | Keyboard | Ctrl+8 opens. J and K, Enter, Ctrl+D duplicates, Ctrl+Enter runs the test. |
| 15 | Accessibility | Tri-state checkboxes expose `aria-checked="mixed"`. The token count is not a live region. |
| 16 | Visual hierarchy | Name and instructions first; limits are grouped and quieter. |
| 17 | Rationale | Profiles turn preferences into reusable, auditable configuration instead of repeating instructions in every task. |
| 18 | Implementation notes | Profiles are versioned JSON documents; each run records the profile version it used, shown in the run's Log tab. |

### 11.8 Automations

Automations run tasks on triggers. They run locally while SXCLAW is open or in the tray.

**Triggers**: Schedule, in plain language ("Every weekday at 09:00"); Folder change (a file matching a pattern appears in a folder); App event (through an integration skill, for example "An email from accounting@ arrives"); At login; Manual only (a saved task template).

**List layout.** Header "Automations" with New automation. Two-line rows (52 px): trigger glyph, name, and a sentence on the second line ("Every weekday at 09:00, summarise new PDFs in Reports"); next run in mono (relative, absolute time in a tooltip); last result as a state glyph plus relative time; mode chip; enabled toggle. Failures in the last 24 hours appear as the red count on the Rail item.

**Detail** (`/automations/:id`) uses the **Automation Sentence**: three stacked blocks in the reading column that mirror the Composer's sentence.

| Block | Label | Contents |
| --- | --- | --- |
| 1 | WHEN | The trigger editor. Under it, "Next 3 runs" with times in mono. |
| 2 | DO | A Composer (13.5, compact variant) holding the task template: intent, context chips, mode, agent, model. |
| 3 | THEN | Delivery: notify me, save outputs to a folder, send a summary (sending always follows the workspace's approval policy). |

Each block is `surface.raised` with `radius.l`. A 1 px vertical `line.default` line joins them through 8 px node dots, echoing the Step Track. The right column (360 px) lists the last 50 runs (time, result glyph, duration, outputs), each opening its run.

**Guardrails**

- Autopilot in an automation needs explicit confirmation, and the row then shows a chip "Runs without asking" in `text.secondary` with an amber dot.
- An unattended run that reaches an approval waits in Needs you and sends a notification. Option: "If no answer within" 30 minutes, 2 hours, or 8 hours, then Skip this run or Stop the automation.
- Runs missed while SXCLAW was closed: "Run once on next launch" (default) or Skip.
- A finished task's Summary offers "Make this an automation" in its overflow menu, which prefills the DO block.

| # | Point | Specification |
| --- | --- | --- |
| 1 | Purpose | Turn repeated work into triggered tasks with clear boundaries. |
| 2 | User goal | "Every Monday, summarise new reports and save the summary to Drafts." |
| 3 | Information architecture | Automation, then trigger, task template, delivery, run history. |
| 4 | Layout | List plus Inspector; detail is a Stage page with the Automation Sentence and run history. |
| 5 | Components | Rows, Toggle (13.31), Composer (13.5, compact), Dropdowns (13.16), Chips (13.28), Table (13.32). |
| 6 | Interaction | Run now (Ctrl+Enter on the detail page). The toggle enables or disables. Duplicate from the row menu. |
| 7 | Animation | Enabling draws the joining line top to bottom (scaleY 0 to 1, 320 ms, `ease.enter`) and lights the node dots volt in sequence, 60 ms apart. Disabling fades the line to `line.subtle` and the dots to `text.tertiary` over 220 ms. When an automation fires, a Running Core replaces the last-result glyph in its row. |
| 8 | Hover | T17; hovering the next-run time shows the absolute time. |
| 9 | Focus | Standard. |
| 10 | Loading | Skeleton rows after 300 ms. |
| 11 | Empty | "Automations run tasks for you on a schedule or when something changes. Start from a finished task, or create one here." with New automation. |
| 12 | Error | A failed run shows its red glyph with the reason on hover. A trigger that cannot work (folder deleted, integration signed out) shows an amber "Trigger unavailable" chip and the detail page explains the fix. |
| 13 | Responsive | Under 1280 px the run history moves below the Automation Sentence. |
| 14 | Keyboard | Ctrl+6 opens. J and K, Enter, Space toggles enabled, Ctrl+Enter runs now. |
| 15 | Accessibility | Each row's accessible name includes its sentence and next run ("Weekly report summary, every Monday at 09:00, next run in 2 days"). |
| 16 | Visual hierarchy | Sentence and next run first; history second. |
| 17 | Rationale | Reusing the Composer's sentence as WHEN, DO, THEN gives one mental model for doing work now and doing it later. |
| 18 | Implementation notes | The scheduler lives in the main process so it survives renderer reloads, and hands each run to the agent runtime exactly like a Composer launch, tagged `origin: automation`. |

### 11.9 Settings

**Layout.** Inside the Stage: a section list on the left (200 px, 30 px rows with the Rail's active indicator bar) and the form in the reading column (720 px maximum). At the top of the form, "Search settings" (Ctrl+F) filters rows across all sections as the user types; matching words get a `surface.accentSubtle` highlight.

**Setting row.** Minimum 52 px, two lines: label in `type.body.m` `text.primary`, description in `type.body.s` `text.tertiary` (at most 2 lines), and the control right-aligned (toggle, 200 px dropdown, segmented control, 200 px slider, or button). Rows are separated by `line.subtle`. Groups have `type.title.s` headers and sit 32 px apart. A 4 px volt dot left of the label marks a non-default value; Reset to default is in the row's hover menu.

**Saving.** Every change applies immediately; there is no Save button. After a change, a 12 px seal tick and "Saved" in `text.tertiary` appear right of the label for 1.2 s, then fade over 220 ms. Settings that need a relaunch add a banner at the top of Settings on `surface.accentSubtle`: "2 changes apply after relaunch." with Relaunch now.

**Sections** (route `/settings/:section`):

| Section | Contents |
| --- | --- |
| General | Launch at login; open to (Command Center or last screen); global hotkey (recorder, default Ctrl+Space, Option+Space on macOS); close button (keep running in the tray, or quit); language; date and time format. |
| Appearance | Density (Compact, Default, Comfortable); UI zoom 90 to 125% in steps of 5; Motion (System, Full, Reduced); Core in Top Chrome (always, or only while active); Rail default (expanded or collapsed); show key hints. |
| Keyboard | Every shortcut in 12.4, grouped the same way, each with a recorder. Conflicts are detected while recording ("Ctrl+Shift+X is used by Computer access. Replace it?"). Reset all, export, import. |
| Notifications and sound | System notifications per event: approval needed (on), run completed while in the background (on), run failed (on), automation failed (on). Follow the OS do-not-disturb (on). Sound: master switch (off by default), each cue from 14.6 with its own toggle and a preview button, volume slider. |
| Privacy and data | Keep everything on-device. What cloud models may receive: screenshots, file contents, context items (separate toggles). Egress log retention (7, 30, or 90 days). Crash reports (off; asks after the first crash). Usage analytics (off by default). Export all data. Clear all history (with confirmation). |
| Computer | The global safety toggles from 11.2, plus a link to the Computer screen. |
| Performance | Rendering mode (Auto, Maximum, Balanced, Efficient); Use Balanced on battery; Prefer high-performance GPU; default local model placement (Auto, GPU, CPU); Yield the GPU to local models (on). A read-only GPU report (renderer, compositing, WebGL2, current tier and reason) with Copy GPU report. |
| Models | Role defaults, linking to Models. |
| Storage | Model cache location (path and Change, with a move progress bar); disk usage by category (models, screenshots and replays, index, logs) as 48-tick bars with sizes; screenshot and replay retention (7, 30, 90 days, or forever); Clear cache. |
| Updates | Channel (Stable, Beta); download updates automatically; release notes. |
| Advanced | Developer mode (adds a Raw events tab to the Inspector); log level; open logs folder; Reset SXCLAW (confirmation requires typing "reset"). |
| About | Version, licences, local model licences. |

| # | Point | Specification |
| --- | --- | --- |
| 1 | Purpose | Every preference in one searchable, instantly applied place. |
| 2 | User goal | "Turn on sounds", "Make it use my GPU", "Where are my models stored?" |
| 3 | Information architecture | The sections above. Every setting is also a palette result (12.2). |
| 4 | Layout | Section list plus reading column. The Inspector is closed on this screen. |
| 5 | Components | Setting row, Toggle, Segmented control, Slider (13.31), Dropdown (13.16), Shortcut recorder (keys drawn as 13.33), Tick bars (13.20), Modal (13.26). |
| 6 | Interaction | Instant apply with the Saved confirmation; search filters live. |
| 7 | Animation | Section change: the form cross-fades in 140 ms with y 4 to 0 while the section indicator slides with `spring.snappy`. Search collapses non-matching rows with FLIP height (`spring.layout`) for the first 30 rows; beyond that, instantly. |
| 8 | Hover | Rows show `surface.hover` so the whole row reads as one setting. |
| 9 | Focus | Tab moves through controls only, not labels. The shortcut recorder shows "Press keys" while recording; Esc cancels. |
| 10 | Loading | Settings are local and load synchronously. Disk usage computes in the background with a travelling segment on each bar. |
| 11 | Empty | Search with no match: "No settings match. Try the command palette for actions." |
| 12 | Error | A setting that fails to apply reverts its control, shows a red outline for 2 s, and an inline message under the row ("Couldn't move the model cache: not enough space on D:"). |
| 13 | Responsive | Under 1280 px the section list becomes a dropdown above the form. |
| 14 | Keyboard | Ctrl+, opens. Ctrl+F searches. Up and Down in the section list, Enter opens a section. |
| 15 | Accessibility | Each control uses its row's label as accessible name and the description as accessible description. The Saved confirmation is announced politely. |
| 16 | Visual hierarchy | Labels first, descriptions quiet, controls aligned on one vertical edge. |
| 17 | Rationale | Instant apply and live search remove the two most common settings frustrations. |
| 18 | Implementation notes | Settings are one typed schema (key, type, default, section, requiresRelaunch, description) that generates both the UI rows and the palette entries, so they can never drift apart. |

## 12. Command Palette, universal search, and keyboard

The Command Palette is the fastest path to everything: every screen, task, file, skill, setting, and action is one Ctrl+K away. Palette commands and keyboard shortcuts come from one registry, so every shortcut is discoverable in the palette and every palette command shows its shortcut.

### 12.1 Palette anatomy

| Part | Specification |
| --- | --- |
| Position | Horizontally centred on the window; top edge at 12% of the window height (minimum 64 px). Width 680 px (720 px at 1920 px and wider). When the selected result has a preview and the window is at least 1440 px wide, the palette widens to 900 px and adds a 280 px preview column on the right. |
| Surface | Glass: `surface.glass` with `blur.l`, `radius.xl`, `shadow.e4`, `z.palette`. Behind it, the scrim token at 60% opacity. Tiers B and C: opaque fallback per 5.9. |
| Input row | 52 px. Left: 20 px aperture glyph in `text.tertiary` (it becomes a `core.s` in Ready when the Ask SXCLAW row is selected). Input in `type.body.l`, placeholder "Search or run a command". Right: the scope chip when scoped ("Tasks" with a remove x) and the Esc key hint. A 1 px `line.subtle` divider below. |
| Section header | 28 px, `type.caps.xs`, `text.tertiary`, 16 px left padding. Not selectable. |
| Result row | 40 px, 8 px horizontal inset, `radius.m`. Left: 16 px type glyph (or a state dot 13.19 for tasks). Title in `type.body.m`: matched characters in `text.primary`, the rest in `text.secondary`. After the title, a context line in `text.tertiary` (path, workspace, section). Right: shortcut as Kbd hints (13.33) or a secondary value in `type.mono.s`. |
| Selection | `surface.selectedStrong` fill plus a 2 px volt-400 bar on the row's left edge. The bar is one shared element that slides between rows with `spring.snappy`. |
| Preview column | 280 px, `surface.input` background, 12 px padding. Task: objective, state, last run, outputs. File: first 40 lines or an image thumbnail. Setting: its description and current value. Command: what it does and its shortcut. |
| Footer | 32 px, `line.subtle` top border, `type.mono.xs` hints: "Up Down move", "Enter open", "Ctrl+Enter alternate", "Tab scope", "Esc close". The Ctrl+Enter label changes with the selection ("Attach to task", "Open in new window", "Run now"). |
| Height | Grows with results to a maximum of 560 px, then the results scroll. |

### 12.2 Result types and actions

| Type | Glyph | Context line | Enter | Ctrl+Enter |
| --- | --- | --- | --- | --- |
| Action (command) | Command's own glyph | Section ("Runs", "Layout") | Run it | Run with options, if it has any |
| Task | State dot | Workspace, relative time | Open the task | Open in a new window |
| File | Kind glyph | Folder path | Preview in the Inspector | Attach to the Composer |
| Skill | Class glyph | Class | Open its detail | Insert its `/` command into the Composer |
| Setting | Settings glyph | Section | Go to it; the row flashes `surface.accentSubtle` for 1.2 s | Flip it, for on or off settings |
| Agent profile | Profile mark | Default mode | Open it | Use it for the next task |
| Model | Provider glyph | Residency, placement | Open it | Use it for the next task |
| Automation | Trigger glyph | Next run | Open it | Run now |
| Context item | Kind glyph | Scope | Open it | Attach to the Composer |
| Workspace | Tint dot | Running and waiting counts | Switch to it (T20) | Open it in a new window |
| Ask SXCLAW | Aperture glyph | "Ask mode: changes nothing" | Launch the query as an Ask-mode task in the background and show its answer in a toast with Open | Put the query in the Composer without launching |

The Ask SXCLAW row appears last whenever the query has 3 or more characters. Nothing launched from the palette can run in Act or Autopilot without passing through the Composer.

### 12.3 Ranking, grouping, empty query

- **Score** = match quality (exact prefix 1.0, word-start prefix 0.8, fuzzy 0.5) multiplied by recency and frequency (frecency with a 14-day half-life) multiplied by a context boost (results of the current screen's type get +20%; in Mission Control, run commands get +40%).
- **Top hit**: when the best result scores at least 1.5 times the next, it gets its own section at the top.
- **Groups** in fixed order: Top hit, Actions, Tasks, Files, Skills, Settings, Agents, Models, Automations, Context, Workspaces, Ask SXCLAW. Five results per group, then a "Show all 23" row that scopes the palette to that group.
- **Typo tolerance**: one edit for words of 4 or more characters, two edits for 8 or more.
- **Empty query**: Recent (the last 5 items opened), then Suggested (commands for the current screen; in Mission Control: Pause, Stop, Take over, Jump to live), then a line of prefix hints.

### 12.4 Scopes and prefixes

| Prefix or shortcut | Scope |
| --- | --- |
| `>` or Ctrl+Shift+P | Actions only |
| `#` | Tasks |
| `@` | Files and context |
| `/` | Skills |
| `:` | Settings |
| `?` | Keyboard shortcuts (search the shortcut map) |
| Ctrl+P | "Go to": tasks and files only |
| Tab on a selected result | Scope to that result's type |
| Backspace in an empty input | Remove the scope |

### 12.5 Universal search engine

- **Sources.** Commands, settings, skills, agents, models, automations, and workspaces are indexed in memory in the search worker. Tasks (title, objective, output names, agent messages) and files (names and paths) are in SQLite FTS5 indexes owned by the utility process. File contents are searched semantically through the local embedding model when "Search file contents" is on.
- **Streaming.** In-memory results render within 30 ms of a keystroke, FTS results within 80 ms, and semantic results within 400 ms. Semantic results arrive as an "In file contents" group whose header shows a 3-tick travelling segment until they land.
- **Stable selection.** The selection is pinned to a result id, not an index. Results that arrive above the selected row are held until the user moves the selection, so the highlighted row never jumps.
- **Privacy.** Search never leaves the device. The Egress meter never moves because of search.
- **Cancellation.** Every keystroke cancels in-flight queries for the previous string.

### 12.6 Palette motion

- **Open**: the Top Chrome search trigger morphs into the palette through a shared layout element (`layoutId="search-to-palette"`) with `spring.snappy`; this happens whether the palette was opened by click or by Ctrl+K. The input text and results fade in 80 ms after the morph starts. The scrim fades in over 180 ms. The backdrop blur itself is never animated; the glass surface fades with its opacity.
- **Typing**: rows update instantly with no per-row animation. Only the selection bar slides. Height changes follow `spring.snappy`.
- **Run**: the chosen row fills `surface.accentSubtle` for 80 ms, then the palette exits.
- **Close** (Esc, click outside, or after a run): opacity to 0 and scale to 0.99 over 140 ms with `ease.exit`; the scrim fades over 140 ms; the Top Chrome trigger reappears.
- **Reduced motion**: 120 ms opacity cross-fades only.

### 12.7 Keyboard shortcut map

Rules that apply to every shortcut:

- macOS mapping: Ctrl becomes Cmd and Alt becomes Option, except the global hotkey (Option+Space) and Esc Esc.
- Single-letter shortcuts (J, K, X, A, E, D, and so on) work only when the Stage or a list has focus and no text input is focused. There are no global single-letter shortcuts.
- Stop, Pause, and Take over can be remapped but never removed.
- The Take over shortcut (Esc Esc) and Stop are registered system-wide only while SXCLAW has custody, so they work while another app is in front, and are released as soon as custody ends.

**Global** (work when SXCLAW is not the focused app)

| Action | Windows and Linux | macOS | When |
| --- | --- | --- | --- |
| Summon SXCLAW and focus the Composer | Ctrl+Space | Option+Space | Always |
| Pause or resume the active run | Ctrl+Shift+. | Cmd+Shift+. | While a run is live |
| Stop the active run | Ctrl+. | Cmd+. | While SXCLAW has custody (in app: always) |
| Take over (pause and give the user control) | Esc Esc within 400 ms | Esc Esc | While SXCLAW has custody |

**Navigation**

| Action | Windows and Linux | macOS |
| --- | --- | --- |
| Command Palette | Ctrl+K | Cmd+K |
| Go to (tasks and files) | Ctrl+P | Cmd+P |
| Actions only | Ctrl+Shift+P | Cmd+Shift+P |
| Command, Tasks, Computer, Files, Context, Automations, Skills, Agents, Models | Ctrl+1 to Ctrl+9 | Cmd+1 to Cmd+9 |
| Settings | Ctrl+, | Cmd+, |
| Workspace Switcher | Ctrl+Shift+W | Cmd+Shift+W |
| Switch to workspace 1 to 8 | Ctrl+Shift+1 to 8 | Cmd+Shift+1 to 8 |
| Back, forward | Alt+Left, Alt+Right | Cmd+\[, Cmd+\] |
| New task | Ctrl+N | Cmd+N |
| Focus the Composer | Ctrl+L | Cmd+L |
| Jump to the next item that needs you | Ctrl+J | Cmd+J |
| Notification Center | Ctrl+Shift+N | Cmd+Shift+N |
| Shortcut sheet | ? (no input focused) or Ctrl+Shift+/ | ? or Cmd+Shift+/ |
| Move between regions | F6, Shift+F6 | F6, Shift+F6 |

**Layout and system**

| Action | Windows and Linux | macOS |
| --- | --- | --- |
| Collapse or expand the Rail | Ctrl+B | Cmd+B |
| Toggle the Inspector | Ctrl+Alt+I | Cmd+Option+I |
| Focus mode | Ctrl+Shift+F | Cmd+Shift+F |
| Computer access on or off (on asks to confirm) | Ctrl+Shift+X | Cmd+Shift+X |
| UI zoom in, out, reset | Ctrl+=, Ctrl+-, Ctrl+0 | Cmd+=, Cmd+-, Cmd+0 |

**Composer** (9.12)

| Action | Windows and Linux | macOS |
| --- | --- | --- |
| Launch, launch in background, new line | Enter, Ctrl+Enter, Shift+Enter | Enter, Cmd+Enter, Shift+Enter |
| Mode: Ask, Plan, Act, Autopilot | Alt+1 to Alt+4 | Option+1 to 4 |
| Model Selector | Ctrl+M | Cmd+M |
| Add context | Ctrl+Shift+A | Cmd+Shift+A |
| Context Picker, Skill Picker | @, / | @, / |
| Recall previous intent | Up (empty Composer) | Up |
| Cancel a launch (within 3 s) | Ctrl+Z | Cmd+Z |

**Runs and Mission Control** (10.13)

| Action | Windows and Linux | macOS |
| --- | --- | --- |
| Pause or resume | Space (Stage focused) | Space |
| Hand control back | Ctrl+Enter | Cmd+Enter |
| Next and previous step | J, K | J, K |
| Next and previous action | Shift+J, Shift+K | Shift+J, Shift+K |
| Jump to live | L | L |
| Toggle Follow live | F | F |
| Switch Live Surface view | 1 to 5 (Live Surface focused) | 1 to 5 |
| Focus the Steer Bar | Ctrl+/ | Cmd+/ |
| Approve, Edit, Deny | A, E, D (Approval Card focused only) | A, E, D |

**Lists** (every list screen)

| Action | Keys |
| --- | --- |
| Move, open, preview | J and K (or Up and Down), Enter, Space |
| Select, select range, select all visible | X, Shift+X, Ctrl+A |
| First and last row | Home, End |
| Archive, retry, re-run | E, Ctrl+R, Ctrl+Shift+R |
| Previous and next view, toggle view | \[ and \], V |
| Filter, clear selection or filter | Ctrl+F, Esc |

**Palette**

| Action | Keys |
| --- | --- |
| Move, open, alternate action | Up and Down, Enter, Ctrl+Enter |
| Jump to the previous or next group | Ctrl+Up, Ctrl+Down |
| Scope to the selected type, remove scope | Tab, Backspace (empty input) |
| Close | Esc |

### 12.8 Shortcut sheet

? (or Ctrl+Shift+/) opens an 880 px modal (13.26) with a search field and the groups above in two columns. A first group, "On this screen", lists the shortcuts relevant to the current screen. Each shortcut is drawn with Kbd hints (13.33). Remapped shortcuts show the user's mapping with a 4 px volt dot.

### 12.9 Accessibility and implementation

- The palette is a `dialog` with `aria-modal="true"` containing a `combobox` that controls a `listbox`; the selection uses `aria-activedescendant`. Group headers are `group` labels. The result count is announced politely after typing pauses for 500 ms ("12 results").
- Focus returns to the element that was focused before the palette opened.
- Use cmdk for list mechanics with its built-in filtering turned off (`shouldFilter={false}`); results come from the search worker.
- The command registry is one module: each command is `{id, title, keywords, section, glyph, shortcut, when(context), run(context)}`. The shortcut handler, palette, menus, and Settings, Keyboard all read this registry. A command whose `when` is false is hidden from the palette and its shortcut does nothing.

## 13. Components

Every component below is specified by anatomy, variants, sizes, states, dimensions, typography, icons, animation, accessibility, and usage rules. Components live in `src/components/` (section 16) and use tokens only. Where a screen section already gives exact dimensions (the Composer in 9.3, the Step Track in 10.3), this section references it instead of repeating it, and the screen section is authoritative.

### 13.1 Shared interaction rules

| Rule | Specification |
| --- | --- |
| State layers | Hover: `surface.hover` overlay on a pseudo-element (T17). Pressed: `surface.pressed` overlay, plus the press scale 0.97 (6.10) on buttons and icon buttons only; rows never scale. Selected: `surface.selected`. Selected and focused: `surface.selectedStrong`. |
| Focus | 5.7. Rows use the inset ring. Focus rings never animate. |
| Disabled | Text and icons in `text.disabled`, no hover or press. Use `aria-disabled="true"` rather than the `disabled` attribute so the control stays focusable, and always give a tooltip explaining why ("Describe the task to launch it"). |
| Loading | A control keeps its width. Its label fades to 0 and a 3-tick travelling segment in `currentColor` at 60% appears centred. Set `aria-busy="true"`. Spinners are forbidden (rule 7 in section 0). |
| Cursor | `default` on buttons, rows, tabs, and menu items (desktop convention). `pointer` only on inline text links. `text` in inputs, `grab` and `grabbing` on drag handles, `col-resize` and `row-resize` on splitters. |
| Hit targets | At least 24 x 24 px. Controls drawn smaller (`control.xs`, 20 px) get an invisible 24 px hit area via a pseudo-element. |
| Rows | Rows used in lists (13.11, 13.13, 13.14, 13.22, 13.24, 13.25) share this behaviour: 4 px inset from the list edges so the hover fill shows its `radius.m` corners; 12 px internal horizontal padding; the whole row is the click target; hover actions appear at the right and replace the metadata they cover; right-click opens the context menu; double-click opens; dragging starts after 4 px of movement. |
| Tooltips | Every icon-only control has a tooltip with its name and shortcut (13.27). |
| Text | Sentence case. No trailing full stops in labels or buttons. Numbers, times, and sizes in mono with tabular figures. |
| Motion | `transform` and `opacity` only. Hover never scales or lifts anything. |
| Colour | Never the only carrier of meaning: every state colour is paired with a shape, glyph, or word. |

### 13.2 Buttons

**Anatomy**: optional leading icon, label, optional trailing element (Kbd hint 13.33, chevron, or count). Labels are one line and never wrap or truncate; shorten the copy instead.

| Variant | Rest | Hover | Pressed | Use |
| --- | --- | --- | --- | --- |
| Primary | Fill `action.primary.bg`, text `text.onAccent` | White overlay at 6% | Fill `action.primary.bgPressed` | The one main action of a region |
| Secondary | Transparent, 1 px `line.default`, text `text.primary` | `surface.hover`, border `line.strong` | `surface.pressed` | Alternatives, Cancel |
| Ghost | Transparent, no border, text `text.secondary` | `surface.hover`, text `text.primary` | `surface.pressed` | Toolbars, low emphasis |
| Danger | Fill `action.danger.bg`, text white | White overlay at 6% | red-700 fill | Confirming destructive actions in dialogs only |
| Danger ghost | Transparent, text red-300 | `surface.errorSubtle` | red fill at 16% | Destructive items outside dialogs |
| Link | Text `text.link`, no padding | Underline | None | Inline in prose only |

| Size | Height | Horizontal padding | Label | Icon | Gap | Radius | Minimum width |
| --- | --- | --- | --- | --- | --- | --- | --- |
| s | 24 | 8 | `type.label.s` | 14 | 4 | `radius.s` | 48 |
| m (default) | 28 | 10 | `type.label.m` | 16 | 6 | `radius.s` | 64 |
| l | 32 | 12 | `type.label.m` | 16 | 6 | `radius.s` | 80 |
| xl | 40 | 16 | `type.label.m` | 20 | 8 | `radius.m` | 96 |

**States**: default, hover, pressed, focus-visible, disabled, loading, and success (icon swaps to a check for 1.2 s, 6.10). The Primary variant used for Launch, dialog confirmation, and Approve carries the pointer-proximity highlight (6.10).

**Rules**: at most one Primary per region (a dialog footer, a card, a header). Destructive confirmations name the action and its count ("Delete 3 tasks"), never "OK" or "Yes". In dialogs the primary button is on the right on every platform, with Cancel to its left. Buttons are native `<button>` elements; buttons with shortcuts set `aria-keyshortcuts`.

### 13.3 Icon buttons

| Size | Box | Icon | Use |
| --- | --- | --- | --- |
| xs | 20 (24 hit area) | 14 | Inside rows and chips |
| s | 24 | 16 | Hover actions, toolbars |
| m | 28 | 16 | Top Chrome, panel headers |
| l | 32 | 20 | Custody Pill, empty states |

Variants: Ghost (default: icon `text.secondary`, hover `surface.hover` and icon `text.primary`), Subtle (`surface.raised` fill), and Toggle (on state: `surface.selected` fill, icon `text.primary`, `aria-pressed="true"`). Radius `radius.s`. A tooltip is mandatory. **Badges**: a 6 px dot at the top-right, offset 1 px outward, with a 2 px ring in the parent surface colour; or a count badge 14 px tall, minimum 14 px wide, `type.mono.xs`, `radius.full`, colour by meaning (volt running, amber needs you, red failures, neutral counts).

### 13.4 Inputs

| Part | Specification |
| --- | --- |
| Field | Height 28 (`control.m`, default), 32 (`control.l`, search and dialogs), or 24 (inline in tables). `surface.input` fill, 1 px `line.default`, `radius.s`, 8 px horizontal padding (10 px at 32). Text `type.body.m` `text.primary`; placeholder `text.tertiary`. |
| Label | Above the field, `type.label.m` `text.secondary`, 6 px gap. Required fields have no asterisk; optional fields say "(optional)" in `text.tertiary`. |
| Helper text | Below, `type.body.s` `text.tertiary`, 4 px gap. |
| Leading and trailing | 16 px leading icon at 8 px inset. Trailing: a clear button (icon button xs) when a search field has a value; a Kbd hint on search fields when empty. |
| Hover | Border `line.strong`. |
| Focus | Border `focus.ring` plus `box-shadow: 0 0 0 2px rgba(107,145,255,0.20)`. This replaces the 5.7 outline for text fields only. Not animated. |
| Error | Border `state.error` at 70%. Message below in `type.body.s` red-300 with a 12 px alert glyph, linked with `aria-describedby`; the field sets `aria-invalid="true"`. Validate on blur or submit, never while the user types for the first time; once an error shows, re-validate on every keystroke so it clears immediately. |
| Disabled | `text.disabled`, fill at 50%, no hover. Read-only: no border, transparent fill, text still selectable. |

Variants: Text; Search (leading search glyph, clear button); Password (reveal toggle icon button); Number (mono, Up and Down change by 1, Shift by 10, stepper arrows on hover); Multiline (3 rows minimum, grows to 12, then scrolls, no resize handle); Markdown (multiline plus a Write and Preview tab pair, 13.17); Path (mono, with a Browse button); Shortcut recorder (shows Kbd hints, "Press keys" while recording, Esc cancels).

### 13.5 Composer

The Composer is one component with four variants. Dimensions, states, and behaviour for the main variant are in 9.3 to 9.5 and 9.14.

| Variant | Where | Rows | Size | Differences |
| --- | --- | --- | --- | --- |
| command | Command Center | Intent, WITH, HOW, estimate preview | 760 x 152 at rest | Full spec in 9.3 |
| steer | Mission Control Steer Bar (10.6) | Intent only, one line | Full Stage width minus 32, 48 px, glass (`blur.m`) | Placeholder "Steer: add an instruction, answer, or correct". `@` attaches context. Enter sends to the live run. |
| follow-up | Task Summary after completion | Intent and a compact HOW row | 96 px | Launches a new run on the same task with its outputs attached. |
| compact | Automations DO block, Agent Test panel | Intent, WITH, HOW | 120 px | `core.m`, no estimate preview, no Autopilot guard popover (automations have their own guardrail). |

Props: `variant`, `workspaceId`, `initialValue`, `onLaunch({intent, context, how})`, `disabledReason`. Sub-components: `IntentField`, `ContextRow`, `HowRow`, `LaunchButton`, `EstimatePreview`. The shared layout id `composer-to-header` applies only to the command variant.

### 13.6 Scope Meter

The Scope Meter shows the estimated size of a task before launch.

| Part | Specification |
| --- | --- |
| Ticks | 16 ticks, each 2 x 10 px, 2 px apart (62 px total), `radius.xs` ends. Unlit: `line.default`. Lit: `text.secondary`. |
| Label | After the ticks, 6 px gap, `type.mono.xs` `text.tertiary`: "About 8 steps, 5 to 15 min". Hidden below 1280 px (the tooltip still has it). |
| Buckets | Quick (1 to 2 steps, under 1 min): 3 ticks. Short (3 to 6 steps, 1 to 5 min): 6 ticks. Multi-step (7 to 15 steps, 5 to 15 min): 10 ticks. Long (16 or more steps, over 15 min): 14 ticks. |
| Extra marks | If the estimate includes computer control, the last lit tick is volt-500. If at least one approval is expected, one amber-400 tick is appended after the lit ticks ("will ask you"). |
| Estimating | A 3-tick segment in `text.tertiary` travels left to right, one pass per 900 ms, looping. |
| Tooltip | "Estimated from similar tasks: about 8 steps, 5 to 15 minutes. Uses Browser and Spreadsheet. Will ask before sending email." |

**Animation**: when the estimate changes, ticks change one at a time toward the new count, 20 ms apart, each fading over 80 ms. **Accessibility**: `role="img"` with the tooltip text as `aria-label`; changes are not announced live.

### 13.7 Mode Switch and segmented control

| Part | Specification |
| --- | --- |
| Container | `surface.input`, 1 px `line.default`, `radius.s`, 2 px inner padding. Height 24 in the HOW row, 28 elsewhere. |
| Segment | 8 px horizontal padding, `type.label.s`, 12 px mode glyph plus label (Ask, Plan, Act, Autopilot). Inactive: `text.secondary`. |
| Active segment | `surface.raised` fill with `shadow.e1`, text `text.primary`. The fill is one shared element that slides between segments with `spring.snappy`. |
| Autopilot | When active, a 4 px amber dot follows its label, marking that it runs without asking. First use per workspace opens the Autopilot guard (9.4). |
| Disabled segment | `text.disabled`, tooltip with the reason ("This workspace is read-only"). |
| Compact variant | Below 1280 px, or when the HOW row lacks space: only the active mode shows as a chip with a chevron; it opens a menu listing the four modes with one-line descriptions. |

The generic segmented control (Computer access scope, settings) uses the same visuals without glyphs. **Accessibility**: `radiogroup` with `radio` segments; Left and Right move and select; Alt+1 to Alt+4 set the mode from anywhere in the Composer. Each segment's tooltip gives the definition from 9.4.

### 13.8 Model Selector

| Part | Specification |
| --- | --- |
| Trigger chip | 24 px in the HOW row, 28 px elsewhere. Provider glyph (14 px), short model name in `type.label.s`, residency glyph (12 px), a 6 px status dot only when not connected, chevron (12 px). Hover `surface.hover`. |
| Popover | 400 px wide, up to 480 px tall, `surface.elevated` (glass `blur.s` over the Live Surface), `radius.l`, `shadow.e3`. |
| Popover contents | Search field (32 px, focused on open). Filter chips: All, On-device, Cloud, Vision, Computer use. Groups: Recommended for this task (up to 2, from the estimate's needs), Workspace default, On-device, one group per cloud provider, Endpoints. |
| Model option | 44 px, two lines: provider glyph, name, context window in mono, 2 px residency stripe, a 6-tick speed bar, a placement word for local models ("GPU" or "CPU"), status dot. A check glyph marks the current model. |
| Unsuitable model | Dimmed to 60% with a reason on the second line ("Needs Computer use for this task"). Still selectable; choosing it shows an inline warning under the HOW row. |
| Footer | Manage models (Ctrl+9) and Add endpoint. |
| Choosing | T25 on the chip. An unloaded local model shows a 12-tick bar filling inside the chip while it loads (Model connecting, 14.2). |

**Accessibility**: the trigger is a button with `aria-haspopup="listbox"`; the popover holds a `combobox` and `listbox`; each option's name reads like "Qwen 7B, on-device, GPU, 38 tokens per second".

### 13.9 Workspace Selector

| Variant | Specification |
| --- | --- |
| Top Chrome trigger | 28 px tall, 8 px padding, 8 px tint dot, name in `type.label.m`, chevron 12 px, maximum width 200 px with ellipsis. Hover `surface.hover`; open `surface.pressed`. Opens the Workspace Switcher (11.4). |
| Spine segment | Tint dot and name in `type.mono.xs` (hidden below 1440 px per 4.4). |
| Form dropdown | A 13.16 dropdown whose options show tint dot and name; used in "Move to workspace" and dialogs. |

States: default, hover, open, loading (the dot's shutter holds closed with rotating arcs, 11.4), warning (a 6 px amber dot at the dot's top-right when folders are offline).

### 13.10 Agent Status

The Top Chrome agent status (4.3, item 6).

| Part | Specification |
| --- | --- |
| Box | 220 px wide, 28 px tall, 6 px padding, `radius.s`, button. |
| Core | `core.m` scaled to fit the 28 px height, in the state of the most urgent live run. |
| Text | One line, `type.label.m`: a state word in `text.primary` then detail in `text.secondary` ("Needs you: approve sending email", "Running: step 2 of 5", "Thinking: planning 4 steps", "Idle"). Ellipsis on overflow. |
| Multiple runs | "2 running, 1 needs you" with the Core showing the most urgent state. Priority: Waiting, then unacknowledged Error, then Executing, then Thinking, then Ready, then Idle. |
| Interaction | Click opens the most urgent task. Hover (400 ms) opens the Runs popover listing every live run. |
| Animation | Text changes use the T25 roll; the Core follows 6.8. |
| Accessibility | A button named "Agent status: needs you, approve sending email. Open task." State changes are announced by the app-level live region, not by this button. |

### 13.11 Task Row

| Part | Specification |
| --- | --- |
| Height | `--row-2` (52 px at Default density). |
| State slot | 24 px wide at the left: `core.s` for live tasks; for finished tasks a 16 px state glyph (seal check, red cross, neutral stop square, archive box). |
| Line 1 | Title in `type.body.m` `text.primary`, ellipsis. |
| Line 2 | `type.body.s` `text.secondary`: current step for running tasks ("Step 3 of 6: Filling the expense form"); the question for needs-you tasks, preceded by a 6 px amber dot; the result for done tasks ("Renamed 42 files, 3 outputs"); the failure reason for failed tasks, in red-300. |
| Right cluster | Fixed-width columns: capability glyphs (up to 4, 14 px, 4 px apart), workspace dot (all-workspaces scope only), model short name (`type.mono.xs`, 80 px), 48-tick progress bar (running only, 96 px), duration (mono, 56 px, right-aligned), relative time (mono, 64 px, right-aligned). |
| Left stripe | 2 px amber stripe for needs-you tasks only. |
| Hover actions | Icon buttons (size s) replacing the right cluster, per 11.1. |

Variants: default (two lines); compact (one line, 32 px, used in Command Center Recent); rail (28 px, `core.s`, title, relative time, used in the Rail's Recent). States: default, hover, selected, focused, running, needs you, completed (settles its text from primary to secondary over 600 ms, 6.10), failed, paused, archived (title in `text.tertiary`), dragging (the `shadow.e2` pseudo-element at full opacity and 90% row opacity; no rotation). **Accessibility**: a `row` in the Tasks `grid`, named as in 11.1.

### 13.12 Task Card

| Part | Specification |
| --- | --- |
| Box | Fills its board column (280 to 360 px), minimum 96 px tall, 12 px padding, `surface.raised`, 1 px `line.subtle`, `radius.l`, `shadow.e1`. |
| Top row | `core.s`, title in `type.body.m` clamped to 2 lines, More icon button (xs) on hover. |
| Middle | Current step or result in `type.body.s` `text.secondary`, clamped to 2 lines. |
| Progress | Running only: a full-width tick bar (13.20), 8 px below the middle text. |
| Bottom row | Capability glyphs, output count, relative time in mono. |
| Needs you | 2 px amber stripe on the inner left edge, following the card's radius. |

Hover: the `shadow.e2` pseudo-element fades in over 140 ms. Selected: the corner brackets from 6.10 plus a `surface.selected` overlay. Focus: 5.7 outline. The card is a `button` inside a column `list`.

### 13.13 Step Row

Used in the Step Track; full layout and node states are in 10.3.

| Part | Specification |
| --- | --- |
| Node | 12 px circle centred on the track line at x = 20 px, states per 10.3. |
| Collapsed | 44 px: step number in `type.mono.xs` `text.tertiary` ("03"), title in `type.body.m`, then right-aligned action count and duration in `type.mono.xs` and a 12 px chevron. |
| Expanded | Adds the rationale in `type.body.s` `text.secondary` (3 lines, then More), the Action Rows indented 40 px, then the checkpoint row. |

Variants: live; historical; plan-proposed (Plan mode: a 12 px drag handle on hover, title editable on double-click, remove icon; reordering uses `spring.layout`); compact (32 px, no rationale, used in Test panels). States: pending (`text.tertiary` title), active (`text.primary`, volt node), done (settles to `text.secondary` over 600 ms, seal node), failed (red node, error line under the title), skipped (a "Skipped" chip, `text.tertiary` title), waiting (amber node), paused (neutral node). Animation: expand and collapse with FLIP height (`spring.layout`); the chevron rotates 90 degrees with `spring.snappy`; new steps stream in per T8. **Accessibility**: the Step Track is a `tree`; steps are `treeitem` at level 1 with `aria-expanded`; actions are level 2.

### 13.14 Action Row

| Part | Specification |
| --- | --- |
| Height | `--row-action` (30 px). Grows to 48 px when it shows an error line. |
| Layout | 40 px indent, then a 14 px kind glyph (click, type, read, write, navigate, run command, screenshot, wait, ask, request), then the verb in `text.secondary` and the target in `text.primary` ("Click Submit in Expensify"), `type.body.s`. |
| Right side | Residency glyph (12 px, cloud actions only), Strike Mark (12 px) once committed (amber for destructive actions), timestamp and duration in `type.mono.xs`. |
| In progress | A hairline progress (13.20) along the bottom edge. |

States: queued (`text.tertiary`), in progress, committed (the Strike Mark draws its 3 strokes 40 ms apart), completed, failed (red cross glyph and an error line), undone (the target is struck through with an "Undone" chip), and aggregated ("Typed 214 characters in 3 fields" with a "x3" count chip; Enter expands). Hover (400 ms): a 160 x 100 px screenshot preview popover and a Jump to moment button. Click selects the action, fills the Inspector (Detail, Input, Result, Screenshot, Raw), and moves the Scrubber. **Accessibility**: `treeitem` at level 2, named "Clicked Submit in Expensify, 14:02:31, committed".

### 13.15 Context menu

| Part | Specification |
| --- | --- |
| Surface | `surface.elevated` (glass `blur.s` when over the Live Surface), `radius.m`, `shadow.e3`, 4 px padding, width 200 to 320 px. |
| Item | 28 px, 8 px padding, `radius.s`. 16 px icon in `text.secondary`, label in `type.body.m`, shortcut as Kbd hints in `text.tertiary` right-aligned, submenu chevron. |
| Highlight | One highlight shared by pointer and keyboard: `surface.selected` fill. |
| Separator | 1 px `line.subtle` with 4 px vertical margin. |
| Group label | `type.caps.xs` `text.tertiary`, 24 px. |
| Destructive item | Text and icon red-300, always last, after a separator. |
| Disabled item | `text.disabled`, tooltip with the reason after 500 ms. |

Opens on right-click, Shift+F10, the Menu key, or a More button. Placement: at the pointer, flipped to stay 8 px inside the window. Motion: opacity 0 to 1 and scale 0.98 to 1 from the click point, 120 ms `ease.enter`; close 80 ms. Submenus open after 120 ms of hover and use a safe triangle so diagonal pointer movement does not close them. Keyboard: Up and Down, Right opens a submenu, Left closes it, Enter, Esc, and type-ahead by first letter. Build on Radix Context Menu and Dropdown Menu.

### 13.16 Dropdown (select)

| Part | Specification |
| --- | --- |
| Trigger (field) | Same box as 13.4 with the value and a 12 px chevron. |
| Trigger (toolbar) | Ghost chip, 24 px: "Sort: Recent" with chevron. |
| Menu | Same surface and items as 13.15. Width is the larger of the trigger width and 180 px. The selected option shows a 14 px volt-400 check in the leading slot. |
| Searchable | More than 10 options: a 28 px search field at the top of the menu. |
| Multi-select | Checkboxes (13.31) in the leading slot; the trigger reads "3 selected". |

Motion: like 13.15, but the transform origin is the trigger's top edge with y -4 to 0. Use Radix Select for single choice, and a Radix Popover with a `listbox` for searchable and multi-select.

### 13.17 Tabs

| Variant | Specification |
| --- | --- |
| Underline (Inspector, page sections) | 36 px tall, 12 px between tabs, `type.label.m`. Inactive `text.secondary`; active `text.primary` with a 2 px volt-400 underline spanning the label, one shared element that slides between tabs with `spring.snappy`. Counts after the label in `type.mono.xs` `text.tertiary`. Tabs that do not fit move into a More dropdown at the right. |
| Pill (toolbars, 11.0 views) | 24 px tall, 10 px padding, `radius.s`, `type.label.s`. The active pill has a `surface.selected` fill that slides between pills with `spring.snappy`, and `text.primary`. |

Arrow keys move focus and activate immediately for light panels; heavy panels (Screenshot, Raw) activate on Enter. Panel content changes with T24. When the Inspector has focus, Ctrl+Tab and Ctrl+Shift+Tab cycle its tabs. **Accessibility**: `tablist`, `tab`, and `tabpanel` with `aria-controls` and `aria-selected`.

### 13.18 Approval Card and permission dialog

**Approval Card** (Mission Control Now and Approvals tabs, expanded Needs You rows, the expanded Custody Pill):

| Part | Specification |
| --- | --- |
| Box | `surface.waitingSubtle`, 1 px amber-400 border at 45%, `radius.l`, 14 px padding, fills the Inspector width (minimum 300 px). The active card adds `glow.amber` on its pseudo-element. |
| Header | 16 px waiting glyph (ring with a gap), "APPROVAL NEEDED" in `type.caps.xs` amber-300, then at the right the step chip ("Step 4") and relative time in `type.mono.xs`. |
| Title | The action in plain language, `type.title.m`: "Send email to 14 recipients". |
| Reason | The agent's reason, `type.body.s` `text.secondary`: "To share the Q3 summary you asked for." |
| Payload preview | `surface.input` box, `radius.m`, 10 px padding, up to 160 px tall then scrolls. Email: To, Subject, first lines of the body. File deletion: count and file list. Command: the command in mono. Purchase: amount, merchant, payment method's last 4 digits. Edits: a diff. |
| Consequence line | 12 px glyphs with `type.body.s` `text.secondary`: residency ("Leaves this device through Gmail") and reversibility ("Can be undone from checkpoint 3" with a seal glyph, or "Can't be undone" with a red-300 glyph). |
| Actions | Deny (secondary), Edit (ghost; turns the payload into editable fields), Approve (primary, labelled with the action: "Send email"). |
| Remember | A checkbox under the actions, only for relaxable classes: "Always allow sending email to these recipients in Research". Never shown for purchases or password fields. |

Rules: an Approval Card never takes focus by itself (Ctrl+J moves focus to it), so a keypress meant for another field can never approve. Approve ignores clicks during the first 400 ms after the card appears. A, E, and D work only while the card has focus. States: active, queued (further approvals collapse to 44 px rows under the active card), editing, approved (T16 compresses it to one line: seal glyph, "Approved: Send email", time), denied (neutral line "Denied"), expired ("Expired. The run is paused."). Accessibility: a `region` named "Approval needed: Send email to 14 recipients", announced assertively once on arrival.

**Permission dialog** (first use of a capability in a workspace): modal size s (13.26). A 24 px capability glyph with its residency glyph, the title "Allow SXCLAW to use Browser in Research?", a short list of what that permits, and three buttons: Don't allow, Allow once (this run), Allow in Research (primary). Esc means Don't allow for this run.

### 13.19 State dot and status indicator

Used wherever the Core would be under 16 px (rule in 3.2) and in dense rows and chips. Shape carries the state, so colour is never alone.

| State | Shape (8 px; 6 px inside chips) | Colour |
| --- | --- | --- |
| Idle | 1.5 px ring | `state.idle` |
| Ready | Solid dot | `state.ready` |
| Thinking | Solid dot with a 1 px outer ring 2 px away | `state.thinking` |
| Executing | Solid dot; the outer ring pulses opacity 0.3 to 1 on a 1.2 s loop | `state.executing` |
| Waiting | Ring with a 90 degree gap at the top | `state.waiting` |
| Completed | 8 px check | `state.completed` |
| Error | 8 px cross | `state.error` |
| Paused | Two 1.5 x 6 px bars | `state.paused` |
| Stopped | 6 px square | `state.paused` |

State changes follow 6.10 (colour cross-fade 220 ms with the shape change). All pulsing dots share one CSS animation and pause offscreen. **Status pill**: 20 px tall, `radius.full`, 8 px padding, a 6 px state dot, label in `type.label.s` ("Running", "Needs you"), fill in the state colour at 12%, text in that ramp's 300 step.

### 13.20 Progress: tick bar, hairline, dial

SXCLAW never uses a generic rounded progress bar.

| Type | Specification |
| --- | --- |
| Tick bar | 12, 24, or 48 ticks. 12 and 24 ticks: 2 x 8 px ticks, 2 px apart. 48 ticks: 1 x 8 px ticks, 1 px apart (96 px). Unfilled ticks `line.default`. Filled: volt-500 while running, seal-400 on completion (settling to `text.tertiary` after 1.2 s), neutral-300 when paused. On failure the tick where it failed turns red-400. Ticks fill one at a time, each fading in over 80 ms, 20 ms apart; a jump of more than 8 ticks fills in one 140 ms fade. Indeterminate: a 3-tick segment travels across every 900 ms. |
| Hairline | 1 px tall, full container width, volt-500. Determinate: `scaleX` from the left. Indeterminate: a segment 30% wide travels via `translateX` every 1.2 s, `ease.inOut`. Used for actions in progress, the top edge of a panel loading content, and under the Top Chrome for route loads longer than 300 ms. |
| Dial | The Core's Executing ring (3.2). A standalone dial for timers and the Custody Pill: 16 or 20 px, 2 px stroke, track `line.default`, fill arc volt-500 drawn with `stroke-dashoffset` from 12 o'clock. |

Accessibility: `role="progressbar"` with `aria-valuenow`, `aria-valuemin`, `aria-valuemax`, or `aria-valuetext` in words ("Step 3 of 6").

### 13.21 Toast

| Part | Specification |
| --- | --- |
| Position | Bottom-right of the Stage, 16 px from its right edge and 16 px above the Spine. Width 360 px. At most 3 visible, newest at the bottom; older toasts shift up (T22). |
| Surface | Glass `blur.m`, `radius.l`, `shadow.e3`, 12 px padding, `z.toast`. |
| Anatomy | 16 px glyph (seal success, volt info, amber warning, red error), title in `type.label.m`, body in `type.body.s` `text.secondary` (2 lines maximum), up to 2 ghost s buttons, close icon button xs, and the 24-tick timeout bar along the bottom edge. |
| Timing | Info and success 5 s; with an action 8 s; warning 10 s; error stays until dismissed. Hover or focus inside any toast pauses every toast's timer. |
| Undo toast | "Archived 3 tasks" with Undo, 8 s. |

Approvals never appear as toasts; they go to Needs You and a system notification. Toasts join the F6 region cycle while visible. Accessibility: `role="status"` (polite); errors `role="alert"`.

### 13.22 Notification item and Notification Center

**Notification Center**: a popover from the Spine bell (Ctrl+Shift+N), 400 px wide, up to 560 px tall, `surface.elevated`, `radius.l`, `shadow.e3`. Header "Notifications" with Mark all read and a settings icon button. Groups: Today, Earlier.

**Notification item**: 60 px, up to three lines. A 6 px volt unread dot at the far left, a 16 px kind glyph (approval, completed, failed, automation, update, system), title in `type.body.m`, detail in `type.body.s` `text.secondary`, time in `type.mono.xs`. Approval items carry a Review button. Click opens the target and marks it read; hover shows a dismiss icon button. Empty: "You're all caught up."

**System notifications** (when SXCLAW is in the background): approval needed, run completed, run failed, automation failed. Title "SXCLAW", body "Rename invoices needs you: approve deleting 3 files". The only notification action is Review; approving from an OS notification is not allowed.

### 13.23 Icons

One library, Lucide with `absoluteStrokeWidth`, plus custom glyphs drawn on the same 24 px grid with the same stroke, round caps and joins, and 2 px corner radius (5.12). Icons are React components generated with SVGR, using `currentColor`. No emoji anywhere.

| Group | Glyphs |
| --- | --- |
| Rail (custom) | `i-command` (aperture), `i-agents` (two nested aperture brackets) |
| Rail (Lucide) | `i-tasks` list-checks, `i-computer` monitor, `i-files` folder, `i-context` book-open, `i-automations` workflow, `i-skills` blocks, `i-models` cpu, `i-settings` settings-2 |
| Residency (custom, 3.7) | `i-res-local`, `i-res-cloud`, `i-res-hybrid`, `i-res-offline`, `i-res-permission` |
| Custody (custom, 3.6) | `i-custody-off`, `-permission`, `-ready`, `-agent`, `-user`, `-paused`, `-approval`, `-denied` (all built on one monitor outline) |
| Strike (custom) | `i-strike-mark` (3 strokes, 60 degrees) |
| Capability classes (custom) | `i-class-files`, `-documents`, `-spreadsheets`, `-browser`, `-email`, `-calendar`, `-code`, `-system`, `-media`, `-data`, `-integrations`, `-custom` |
| Action kinds (Lucide) | click mouse-pointer-click, type keyboard, read file-search, write file-pen, navigate globe, run command square-terminal, screenshot scan, wait hourglass, ask message-circle-question, request arrow-up-right |
| Modes (custom) | `i-mode-ask`, `i-mode-plan`, `i-mode-act`, `i-mode-autopilot` |

### 13.24 File item

| Variant | Specification |
| --- | --- |
| Row (Files screen) | One line at `--row-1`: 2 px access stripe, 16 px kind glyph (document, spreadsheet, image, PDF, code, archive, audio, video, folder, other), name in `type.body.m` with the extension in `text.tertiary`, size and modified in mono, used-by count, and a volt dot if SXCLAW wrote it. |
| Output tile (Summary outputs tray) | 160 x 120 px, `surface.raised`, `radius.m`: an 84 px preview (image, first-page render, or a 24 px kind glyph on `surface.input`), name in `type.label.s`, and "PDF, 240 KB" in `type.mono.xs`. Hover actions: Open, Reveal, Attach. Can be dragged out to the OS (Electron `startDrag`). |
| Chip | See 13.28, context chip. |

States: default, hover, selected, focused, excluded (50% opacity with an "Excluded" chip), missing (red glyph), indexing (tick bar).

### 13.25 Skill item

The Capability Row is fully specified in 11.5. Two more variants:

- **Skill Picker row** (the Composer's `/` picker): 36 px, a 24 px socket, name plus the command in `type.mono.xs`, description on one line. Enter inserts the skill token.
- **Skill token** (inside the intent text): 20 px, 12 px class glyph, `/name` in `type.mono.xs`, `surface.accentSubtle`, `radius.xs`, rendered by the overlay layer described in 9.14.

### 13.26 Modal

| Part | Specification |
| --- | --- |
| Widths | s 400, m 520, l 600, xl 880 px. Maximum height 80% of the window; the body scrolls between a sticky header and footer. |
| Surface | Glass `blur.l`, `radius.xl`, `shadow.e4`, `z.modal`, over the scrim. |
| Header | 52 px: title in `type.title.m`, optional description in `type.body.s` `text.secondary`, close icon button (m) at the right unless the dialog is blocking. |
| Body | 20 px padding. |
| Footer | 60 px, buttons at size l, right-aligned, Cancel left of the primary. An optional left-aligned tertiary element (checkbox or link). |
| Motion | T21. |

Behaviour: focus is trapped; initial focus goes to the first input, else the primary button, except in destructive dialogs where it goes to Cancel. Esc closes unless blocking. Clicking the scrim closes only when nothing has been typed; otherwise an inline "Discard changes?" line appears in the footer. Modals never stack; a second step replaces the content inside the same modal. **Confirmation pattern**: size s, title as a question ("Delete 3 tasks?"), body as the consequence ("Their outputs stay in your folders. This can't be undone."), buttons Cancel and a Danger button naming the action. Resetting the app or deleting a workspace also requires typing the confirmation word. Accessibility: `dialog`, or `alertdialog` for confirmations, with `aria-labelledby` and `aria-describedby`; focus returns to the invoking element. Build on Radix Dialog and Alert Dialog.

### 13.27 Tooltip

`surface.overlay` fill, 1 px `line.strong`, `radius.m`, 6 px by 8 px padding, `type.body.s` `text.primary`, maximum width 280 px, `z.tooltip`, no arrow, 6 px from the target, top by default with flipping. A shortcut follows the label as small Kbd hints (13.33) with an 8 px gap. Timing and motion per 6.10; hide in 80 ms. Tooltips also appear on keyboard focus. They never contain interactive content and never hold information that exists nowhere else (icon-only names are also `aria-label`s). Build on Radix Tooltip.

### 13.28 Chips

| Variant | Specification |
| --- | --- |
| Context chip (WITH row) | 24 px, 8 px padding, `radius.s`, `surface.raised`, 1 px `line.default`. A 12 px residency or kind glyph, label in `type.label.s` (maximum 180 px, ellipsis), and a remove x (icon button xs) on hover or focus. The workspace chip has a tint dot and no remove. |
| Filter chip (toolbars) | 24 px. Inactive: 1 px dashed `line.default`, `text.secondary`, "Status" with a plus glyph. Active: `surface.selected`, `text.primary`, "Status: Running" with a remove x. |
| Capability chip (Models) | 20 px, `radius.xs`, `surface.input`, `type.label.s` `text.secondary`. |
| Mention token (in text) | 18 px inline, `surface.accentSubtle`, `radius.xs`, volt-200 text, drawn by the intent field's overlay. |

States: default, hover, focus (5.7), selected, adding (scale 0.9 to 1 and opacity, `spring.snappy`), removing (scale 0.9 and opacity 0 over 120 ms, siblings close the gap with `spring.layout`). Overflow: a "+3" chip opens a popover list. Accessibility: remove buttons are named ("Remove Q3-report.pdf"); Backspace removes the focused chip.

### 13.29 Scrubber

The Mission Control timeline (behaviour in 10.5).

| Part | Specification |
| --- | --- |
| Box | 40 px tall, the Stage width minus 32 px. |
| Track | 1 px `line.default` at mid-height. |
| Action ticks | 1 x 8 px, placed by time (or by index with the "By step" toggle). Colours: `text.tertiary` default, volt-500 at 70% committed, amber destructive, red failed. |
| Step boundaries | 12 px ticks in `line.strong`; the step number appears above on hover. |
| Checkpoints | 6 px seal-400 squares rotated 45 degrees. |
| Playhead | 2 px volt-400 line, 24 px tall, with an 8 px circular handle on top. At the live edge a "LIVE" label in `type.caps.xs` sits beside it and the playhead stays glued to the edge. |
| Hover preview | A 160 x 100 px screenshot thumbnail and the time above the pointer, updated once per frame from the thumbnail cache. |

Dragging replays the Live Surface at up to 30 fps on Tier A and 15 fps on Tier B. Ctrl+wheel zooms the time axis from 1 to 20 times around the pointer. Keyboard: Left and Right by action, Shift+Left and Shift+Right by step, Home, End, L for live. Accessibility: `role="slider"` with `aria-valuetext` like "Action 42 of 118, 14:03:12, clicked Submit".

### 13.30 Custody Pill

| Part | Specification |
| --- | --- |
| Placement | In the overlay window of each controlled display, top-centre, 12 px below the top edge (below the menu bar on macOS). Draggable along the top edge; the position is remembered per display. |
| Box | 36 px tall, `radius.full`, glass `blur.m`, `shadow.e3`, padding 6 px (12 px on the left). |
| Anatomy | 16 px custody glyph in the state colour; state text in `type.label.m` ("SXCLAW has control", "You have control", "Paused", "Needs you"); the task title in `text.tertiary` (maximum 200 px); then buttons at size s: Pause, Take over (with the Esc Esc hint), Hand back, Resume, and Stop as a danger-ghost icon button, depending on state (3.6). |
| Approval expansion | Grows to 420 px wide with a compact Approval Card: title, consequence line, Deny and Approve. The 400 ms arm delay applies. |
| Dodging | If the agent's next action targets a point under the pill, the pill slides to the other half of the top edge 150 ms before the action (`spring.smooth`) and returns afterwards. |

Motion: T26 drop-in (y -12 to 0, `spring.snappy`); width changes between states use FLIP with `spring.snappy` and the text rolls (T25); the approval expansion animates height with FLIP while its content fades in. The overlay window ignores the mouse everywhere except the pill (7.7), and content protection keeps the pill out of the agent's captures. Every pill button has an accessible name; state changes are announced from the main window's live region.

### 13.31 Toggle, checkbox, radio, slider

| Control | Specification |
| --- | --- |
| Toggle | Track 28 x 16 px, `radius.full`. Off: `ink.300` track, 12 px neutral-300 thumb. On: volt-600 track, white thumb. 2 px thumb inset. Motion per 6.10. `role="switch"`. |
| Checkbox | 14 x 14 px, `radius.xs`, 1 px `line.strong`, `surface.input`. Checked: volt-600 fill with a white 1.75 px check drawn per 6.10. Indeterminate: a white 8 px dash. 24 px hit area; label 8 px to the right in `type.body.m`. |
| Radio | 14 px circle, 1 px `line.strong`. Selected: volt-500 border and a 6 px volt-400 inner dot that scales from 0 to 1 with `spring.snappy`. |
| Slider | 4 px track in `line.default`, filled part volt-500, 14 px neutral-100 thumb with `shadow.e1`. Hover and drag add a `0 0 0 4px rgba(107,145,255,0.16)` halo (never a size change). The value shows in mono to the right (48 px) and is editable on click. Stepped sliders show 1 x 4 px ticks in `line.strong`. Keys: arrows step, Page Up and Page Down step by 10, Home and End. |

All four use the 5.7 focus ring and `text.disabled` colours when disabled.

### 13.32 Tables

| Part | Specification |
| --- | --- |
| Header | 32 px, sticky, `surface.stage` with a 1 px `line.default` bottom border. Labels in `type.label.s` `text.tertiary`. |
| Rows | `--row-table` height, 12 px cell padding, 1 px `line.subtle` dividers (0.5 px at device pixel ratio 2 or more). |
| Alignment | Text left; numbers, sizes, and times right-aligned in mono with tabular figures. |
| Sorting | Click a header to sort; the sorted column's label turns `text.primary` with a 12 px arrow; `aria-sort` is set. |
| Resizing | 4 px handles on header edges, `col-resize` cursor, minimum 64 px, widths saved per table. |
| Selection | A 32 px checkbox column when multi-select is enabled. |
| Overflow | Cells truncate with a tooltip. More than 60 rows are virtualised. |

Interactive tables use `role="grid"` with arrow-key cell navigation; read-only tables use native table semantics.

### 13.33 Kbd hint

Key caps: 18 px tall, minimum 18 px wide, 5 px horizontal padding, `radius.xs`, `surface.input`, 1 px `line.default`, `type.mono.xs` `text.secondary`. Each key is its own cap with 2 px between caps; sequences like Esc Esc show two caps. Windows and Linux use words (Ctrl, Shift, Alt, Enter, Esc). macOS uses the standard modifier symbols for Command, Option, Shift, and Control, which are keyboard symbols, not emoji. Small variant: 16 px, no border, `text.tertiary`, used in menus and tooltips.

### 13.34 Empty State Block

Placed where the first row would be, left-aligned to the grid, maximum width 480 px. A 20 px glyph (the screen's icon) in `text.tertiary`; a headline in `type.title.s` `text.primary` saying what this place is for; one line in `type.body.s` `text.secondary` saying what to do; one button (primary or secondary) with its shortcut hint; optionally up to 3 real suggestion rows. No illustrations, mascots, or large centred art. Copy explains value rather than absence ("Finished tasks and their outputs are kept here.", not "No tasks yet!") and never uses exclamation marks. Enters with T1.

### 13.35 Error Panel

| Part | Specification |
| --- | --- |
| Box | `surface.errorSubtle`, 1 px red-400 at 35%, `radius.m`, 12 px padding. |
| Content | 16 px red cross glyph; title in `type.label.m` `text.primary` saying what happened ("Couldn't load tasks"); body in `type.body.s` `text.secondary` saying why in plain language and what to do. |
| Actions | Retry (secondary s); a fixing action when one exists ("Open settings"); Show details (ghost), which reveals the error code, message, time, and correlation id in `type.mono.xs` with Copy details; Report, which opens a prefilled report the user reviews before anything is sent. |
| Auto-retry | Network errors retry with backoff (1, 2, 5, 10 s, then stop), showing "Retrying in 5 s" in mono. |

Variants: inline (one 32 px row, used in Readiness and forms), panel (default), and blocking (fills the reading column when the app cannot work at all, for example the agent runtime will not start, with Restart runtime and Open logs). Accessibility: `role="alert"` when caused by the user's action, otherwise `role="status"`.

## 14. States: first run, empty, loading, error, permission, notifications, sound

This section defines every non-ideal state once. Screens reference these patterns; they never invent their own.

### 14.1 First run and empty states

**First run** is the one place SXCLAW is allowed a cinematic moment, and it lasts under 2 seconds.

| Step | What the user sees | Notes |
| --- | --- | --- |
| 1. Wake | The window opens on the Stage with the lattice. `core.xl` sits at the optical centre in Idle, then runs the Ready wake sweep (320 ms) and the Wake Ripple (780 ms). Below it, in `type.display.m`: "SXCLAW does the work on your computer." and one Continue button. | Reduced motion: static Core in Ready, no ripple. |
| 2. Model | Two choices as large rows: "Use the on-device model" (size, "Runs on your GPU" or "Runs on your CPU" detected live, residency glyph) and "Connect a provider" (cloud glyph). Download progress uses the tick bar with bytes and speed; the user can continue while it downloads. | The on-device row is first and preselected. |
| 3. Computer access | Explains in two sentences what control means, shows the Custody Frame on a small illustration drawn with the real component, and offers Turn on (runs 11.2's permission flow) or Not now. | Optional. |
| 4. Folders | Add up to 3 folders to index with access level. | Optional. |
| 5. Land | Command Center with "Three ways to start" built from what was granted (9.10) and the Readiness checklist. | The first Composer focus plays T4. |

**Empty-state principles** (component 13.34): explain what the place is for, give one action, use real suggestions or none, stay left-aligned where content will appear, no illustrations, no exclamation marks. The empty copy for every screen is specified in that screen's point 11 (sections 9 to 11). Filtered-to-nothing always reads "No \[items\] match these filters." with Clear filters.

### 14.2 Loading patterns

Global rules: no spinners. Nothing loading-related appears before 300 ms, except the Core's state. Once a loading indicator is shown, it stays at least 500 ms so it never flickers. Every wait over 10 s gains words; every wait over 60 s gains a way out.

| Pattern | Visual | Words | After 10 s | After 60 s |
| --- | --- | --- | --- | --- |
| Agent thinking | Core in Thinking. A ghost step in the Step Track with a 3-tick travelling segment. Top Chrome status "Thinking: planning". | Status line only | Elapsed time in mono next to the ghost step | "Still thinking. The model is responding slowly." with Switch model and Stop |
| Tool preparing | The queued Action Row shows an indeterminate hairline and "Preparing Browser". | "Preparing \[tool\]" | "Starting Browser is taking longer than usual." | Error Panel with Retry and Show details |
| Workspace loading | Top Chrome dot shutter held closed with slowly rotating arcs (11.4); Stage skeletons. | None | "Loading Research" under the Stage toolbar | Error Panel |
| Files indexing | Tick bars with counts on folder rows and the Rail item. Never blocks use. | "Indexing 4,210 of 12,800" | Adds an estimate: "About 3 min left" | Continues; no timeout |
| Model connecting | Model chip fills a 12-tick bar; the Spine model segment shows a travelling segment and "Connecting". Local models show "Loading 18 of 32 layers, GPU". | "Connecting to \[model\]" | Cloud: "Still connecting" | Cloud times out at 15 s into an error with Retry and Use on-device model |
| Computer connecting | The Spine computer segment shows a travelling segment and "Connecting". | "Connecting to computer control" | Same | Times out at 10 s: "Computer control isn't responding." with Restart control service |
| App start | No splash screen. The window shows after its first paint with the shell and a working Composer. Runtime start-up appears as a Readiness row. | Readiness row | Readiness row explains | Blocking Error Panel only if the runtime cannot start at all |
| Page data | Skeleton rows (T23) and the Top Chrome hairline after 300 ms. | None | "Still loading" in the toolbar | Error Panel |
| Streaming text | Agent messages stream word by word; each new word fades in over 80 ms. A static 6 x 14 px volt block sits at the end while streaming (it does not blink). | None | Continues | Continues |

### 14.3 Error states

Every error answers three questions in this order: what happened, why, and what to do. Show details reveals the technical part; it is never the headline.

| Level | Component | Use |
| --- | --- | --- |
| Field | Input error (13.4) | Invalid input |
| Row | Row second line in red-300 plus a red glyph | One item failed inside a working list |
| Panel | Error Panel (13.35) | A region cannot show its content |
| Toast | Error toast (13.21, stays until dismissed) | A background action failed |
| Run | Step and action failure in Mission Control with recovery choices | The agent could not complete something |
| Blocking | Blocking Error Panel | The app cannot work at all |

**Common errors and their copy**

| Situation | Title | Body | Actions |
| --- | --- | --- | --- |
| Cloud model unreachable | Couldn't reach Claude | The provider didn't respond within 15 seconds. Your task is paused, nothing was lost. | Retry, Use on-device model, Show details |
| Rate limited | The provider is limiting requests | Too many requests in a short time. SXCLAW will retry in 20 seconds. | Retry now, Switch model |
| Key rejected | The API key was rejected | The provider returned 401. The key may be expired or revoked. | Update key, Show details |
| Local model out of memory | Not enough graphics memory | The model needs 7.1 GB and 5.8 GB is free. | Load split across GPU and CPU, Load on CPU, Choose a smaller model |
| Disk full | Your disk is full | SXCLAW couldn't save the output. 120 MB is needed. | Open Storage settings, Retry |
| OS permission denied | macOS blocked screen access | SXCLAW needs Screen Recording permission to see your screen. | Open System Settings |
| Element not found | Couldn't find the Submit button | The page changed after SXCLAW looked at it. | Retry step, Take over, Skip step |
| File locked | The file is open in another app | Excel has budget.xlsx open, so it can't be changed. | Retry, Skip step |
| Offline | You're offline | Cloud models and web tasks will wait. On-device work continues. | Use on-device model |
| Tool crashed | The browser tool stopped unexpectedly | This run is paused at step 3. | Restart tool and retry, Show details |

**Run failure recovery.** A failed step offers, in this order: Retry step, Edit and retry (opens the step's instruction in the Steer Bar), Retry from checkpoint (restores files changed since the last checkpoint, 10.3), Skip step, and Stop run. **Automatic retries** by the agent are not errors: the Action Row shows a "Retry 1 of 2" chip in `text.tertiary`, and only the final failure turns red.

**Copy rules**: plain language, no blame ("Couldn't", never "You failed to"), no raw codes in titles, no "Oops" or exclamation marks, name the real app or file, and say what state the work is in ("Nothing was lost", "Paused at step 3").

### 14.4 Permission states

Amber means a decision is needed from the user. A policy block is not a decision, so it uses a neutral lock.

| Permission state | Glyph and colour | Where it shows | Action |
| --- | --- | --- | --- |
| OS permission missing | Amber dot on the custody or residency glyph | Spine, Computer screen, Readiness | Open the exact OS settings page (11.2 permission flow) |
| Capability first use | Permission dialog (13.18) | Modal during a run | Don't allow, Allow once, Allow in workspace |
| Action approval | Approval Card (13.18), Custody Pill expansion | Mission Control, Needs You, Pill | Deny, Edit, Approve |
| Folder not granted | Amber dot on the folder glyph | Context Picker, Files | Add folder |
| New network destination (Careful preset) | Approval Card with the domain and the data being sent | Mission Control | Deny, Allow once, Always allow this domain |
| Blocked by policy | Neutral 12 px lock, `text.tertiary` | Action Row, Approval area | "Research's policy doesn't allow deleting files." with Change policy (opens the workspace's Permissions tab) |
| Revoked mid-run | Red flash of the custody corners (3.6) | Screen overlay, Spine | The run pauses; the Now tab explains and offers Turn access back on |

### 14.5 Notifications

| Level | Channel | Used for |
| --- | --- | --- |
| 1 Ambient | Spine counters, Rail badges, Agent Status | Everything that changes state |
| 2 In-app | Toast | Finished background work, undoable actions, background errors |
| 3 Attention | Needs You strip, Custody Pill expansion, Top Chrome status | Approvals and questions |
| 4 System | OS notification, optional sound | Approvals, completions, and failures while SXCLAW is in the background |

| Event | Foreground | Background |
| --- | --- | --- |
| Approval needed | Levels 1 and 3 | Levels 1, 3, and 4 (always, unless the OS is in do-not-disturb) |
| Run completed | Level 1; toast only if the user is on another screen | Levels 1 and 4 |
| Run failed | Levels 1 and 2 | Levels 1 and 4 |
| Automation failed | Levels 1 and 2 | Levels 1 and 4 |
| Update available | Level 1 (Spine version dot) | Level 1 |

Batching: completions within 10 s of each other merge into one ("3 tasks completed"). At most one system notification per 10 s, except approvals, which are never batched or delayed. All notifications are also recorded in the Notification Center (13.22).

### 14.6 Sound (optional)

Sound is off by default. Turning the master switch on in Settings enables every cue except Strike, which stays off until chosen. Sounds are short, quiet, tonal, and built from the same idea as the Aperture: small precise clicks and soft tones, never melodies or voices.

| Cue | Event | Character | Length | Default when master is on |
| --- | --- | --- | --- | --- |
| Wake | Summoning SXCLAW with the global hotkey | A soft rising two-note tone | 180 ms | On |
| Launch | A task launches | An airy tick followed by a short breath | 220 ms | On |
| Strike | An action commits | A very quiet dry tick | 40 ms | Off |
| Needs you | An approval or question arrives | Two warm tones, the second lower | 360 ms | On |
| Complete | A run completes | A rising three-note figure, the last note held briefly | 420 ms | On |
| Error | A run fails | Two muted falling tones | 300 ms | On |

Specification: Opus, 48 kHz, mono, peaks at -18 dBFS, integrated loudness about -30 LUFS, bundled (about 1 MB total, 7.10). Played through one Web Audio context created on the first user gesture; the volume slider scales a single gain node. The same cue never plays more than once per 800 ms; Strike at most once per 2 s. Sounds respect the OS mute and do-not-disturb states. Sound is never the only signal for anything.

## 15. Accessibility and responsive behaviour

### 15.1 Accessibility requirements

Target: WCAG 2.2 level AA across the whole app, plus the agent-specific rules below. Accessibility is part of each component's definition of done (17.4), not a later pass.

| Area | Requirement |
| --- | --- |
| Contrast | Text tokens meet the ratios in 5.2 (`text.tertiary` 4.8:1 on the Stage). Focus rings, input borders on focus, state glyphs, and tick fills reach at least 3:1 against their surface. Colour is never the only carrier of meaning (13.1). |
| Keyboard | Every function is reachable by keyboard. F6 and Shift+F6 cycle regions (Top Chrome, Rail, Stage, Inspector, Spine, and toasts when visible). The first focusable element in the Top Chrome is a "Skip to content" link, visible only when focused. No focus traps except modals and the palette. Tab order follows visual order. |
| Landmarks | Top Chrome `banner`, Rail `navigation`, Stage `main`, Inspector `complementary`, Spine a `region` named "System status". |
| Live regions | Exactly two, at the app root: `app-status` (polite) and `app-alert` (assertive). Components request announcements through one `announce(text, priority)` helper, which coalesces polite messages to at most one per second. Announced: custody changes (assertive), approvals (assertive), run start, step changes, completion, failure (polite). Individual actions are never announced; Settings, Accessibility, "Announce each action" turns them on. |
| Screen reader naming | The Core and all decorative motion (State Light, lattice, ripple, Strike reticle) are `aria-hidden`. Every state they show also exists as text in an accessible name or live announcement. |
| Accessible run view | Mission Control has a "Text view" toggle (Ctrl+Shift+T) that replaces the Live Surface with a plain, fully navigable list of every action as a sentence ("14:03:12 Clicked Submit in Expensify. Result: page changed to Confirmation."). |
| Motion | Reduced motion per 6.11. Nothing flashes more than 3 times per second. The Wake Ripple and State Light stay under 16% alpha. |
| Target size | At least 24 x 24 px (WCAG 2.2, 2.5.8), via hit-area pseudo-elements where drawn smaller. |
| Timing | Toast timers pause on hover and focus. Approvals never expire unless the user set an automation timeout (11.8). Nothing else is time-limited. |
| Forced colours | Under `@media (forced-colors: active)` (Windows High Contrast): borders use `CanvasText`, focus uses `Highlight`, glass, State Light, lattice, and shadows are off, and state glyph shapes carry meaning alone. |
| Increased contrast | Under `prefers-contrast: more` or Settings, Accessibility, Contrast: line token alphas rise by 60%, `text.tertiary` maps to neutral-300, and hover and selection overlays double in alpha. |
| Zoom | UI zoom 90 to 125% (Settings) through Electron's zoom factor, on top of OS scaling. Every screen stays usable at 125% on a 1366 x 768 display (15.2). |
| Writing direction | v2 is left-to-right only, but all layout CSS uses logical properties (`margin-inline-start`, `inset-inline-end`) so right-to-left can be added without rework. |
| Cognitive load | Consistent placement of actions across screens; destructive actions confirm and name their effect; undo is offered wherever the action is reversible. |
| Assistive technology support | Must pass with NVDA and Narrator on Windows and VoiceOver on macOS; Orca on Linux is best effort. Electron's accessibility tree is enabled automatically when assistive technology is detected. |

### 15.2 Breakpoints and responsive rules

Shell regions respond to the **window width** (media queries through a single `useBreakpoint` hook). Components respond to **their own container width** with CSS container queries, so a Task Row behaves the same in a wide Stage and in a narrow Inspector.

| Window width | Rail | Inspector | Stage padding | Command Center | Mission Control |
| --- | --- | --- | --- | --- | --- |
| 1180 to 1279 | Auto-collapsed to 56 px with hover peek | Overlays the Stage instead of pushing it: floats from the right with `shadow.e3`, closes on Esc or an outside click | 16 px | Column fills the Stage; compact HOW row (9.11) | Inspector closed by default; the Now tab's content sits in a collapsible panel at the top of the Step Track; Step Track 320 px (10.12) |
| 1280 to 1439 | The user's choice | Pushes the Stage; default 320 px | 24 px | Reference layout | Same as the row above |
| 1440 to 1919 | The user's choice | Pushes; default 360 px | 32 px | Reference layout | Reference layout |
| 1920 to 2559 | The user's choice | Pushes; default 400 px | 40 px | 960 px column, two columns below the Composer | Reference layout |
| 2560 and wider | The user's choice | Pushes; default 400 px | 48 px | Same as the row above | Third Detail column (420 px) between the Live Surface and Inspector |

| Window height | Change |
| --- | --- |
| 720 to 799 | Composer top edge fixed at 64 px; Recent shows 4 rows; Mission Control Scrubber 32 px and Run Header 48 px; modals may use 90% of the height. |
| 800 and taller | Reference. |

**Container query thresholds** for the most important rows:

| Component | Container width | Change |
| --- | --- | --- |
| Task Row | Under 640 px | Hides model and duration columns |
| Task Row | Under 520 px | Hides capability glyphs; the progress bar shrinks to 24 ticks |
| Model Row | Under 600 px | Capability chips and price move to the second line |
| Capability Row | Under 560 px | Hides usage and source |
| Approval Card | Under 340 px | Actions stack: Approve full width, then Edit and Deny side by side |
| Toolbar | Under 720 px | Filter chips collapse into a Filters dropdown with a count |

**Small and scaled displays.** The window minimum is 1180 x 720 logical pixels (section 0). When the display's work area is smaller than that (for example 1366 x 768 at 125% OS scaling), SXCLAW lowers its UI zoom just enough for the minimum window to fit (never below 80%) and says so once in a toast: "SXCLAW reduced its zoom to fit this display. Change in Settings, Appearance."

**Ultrawide displays** (3440 px and wider): list screens cap their content at 1600 px and stay left-aligned to the grid; Mission Control uses the full width.

**Moving between displays.** When `devicePixelRatio` changes, canvases (Core, ripple, Live Surface) re-create their backing stores at the new ratio on the next frame, and the thumbnail cache refetches at the new size.

**During live window resizing**: State Light transitions and the Wake Ripple are suspended, expensive measurements are debounced by 100 ms, and virtualised lists recompute on animation frames only.

## 16. Implementation architecture

This section tells the implementer exactly what to use, where each file goes, what data the UI receives, and in which order to build. Build against the mock runtime (16.5) first; the real agent plugs into the same event contract.

### 16.1 Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Desktop shell | Electron, current stable (7.1) | One rendering engine on every OS, so GPU compositing and motion match everywhere. |
| Build | Vite with electron-vite (separate main, preload, renderer, and overlay builds) | Fast builds, lazy-loaded routes, worker bundling. |
| UI | React 18 or newer, TypeScript in strict mode | Mature ecosystem for every library below. |
| Animation | Motion (framer-motion) for springs, layout (FLIP), and shared `layoutId`; plain CSS transitions for hover and colour | Shared-element transitions are central to this design (6.6). |
| Accessible primitives | Radix UI: Dialog, Alert Dialog, Dropdown Menu, Context Menu, Popover, Tooltip, Tabs, Select, Switch, Checkbox, Radio Group, Slider | Correct keyboard and screen-reader behaviour without reinventing it; unstyled, so tokens apply cleanly. |
| Palette mechanics | cmdk with `shouldFilter={false}` | List keyboard behaviour; results come from the search worker. |
| Long lists | TanStack Virtual | Rule 11 in section 0 (more than 60 rows). |
| Live state | Zustand stores with selectors | Minimal re-renders at 50 events per second. |
| Request data | TanStack Query over typed IPC | Caching and invalidation for lists (tasks, models, skills). |
| IPC validation | zod schemas shared by main, preload, and renderer | A malformed event can never crash the renderer. |
| Styling | CSS Modules plus `tokens.css` and `typography.css` | Explicit, token-only styling; easy to lint. |
| Icons | lucide-react and SVGR for `src/icons/custom` | 13.23. |
| Text processing | remark and rehype for markdown, Shiki for code, both in the text worker | Keeps parsing off the main thread (7.7). |
| Testing | Vitest, Testing Library, Playwright for Electron, axe-core, Storybook with Playwright screenshot tests | Section 17. |
| Linting | ESLint (TypeScript, react-hooks, jsx-a11y) and stylelint with a rule that rejects raw colours and raw pixel values except 0 and 1px outside `tokens.css` | Enforces rule 1 of section 0 mechanically. |

### 16.2 Folder structure

```text
sxclaw/
  electron/
    main/
      index.ts            app lifecycle, command-line GPU switches (7.2)
      windows.ts          main and task windows, title bars per platform (8.4)
      overlay.ts          one transparent overlay window per display (7.7)
      custody.ts          custody state machine, single source of truth
      input-hook.ts       physical input detection for touch-to-pause (11.2)
      gpu.ts              GpuReport, crash counting, tier hints
      shortcuts.ts        global shortcuts, registered and released by custody
      scheduler.ts        automations (11.8)
      keychain.ts         API keys (never sent to a renderer)
      ipc/                typed handlers, zod-validated
    preload/
      index.ts            exposes window.sxclaw with the typed API only
  src/                    main window renderer
    app/                  App.tsx, router.tsx, providers.tsx
      shell/              TopChrome, Rail, Stage, Inspector, Spine, Splitter
    screens/
      command/  tasks/  task/mission-control/  task/summary/  computer/
      files/  context/  workspaces/  skills/  models/  agents/
      automations/  settings/
    components/           one folder per component in section 13
      button/  icon-button/  input/  composer/  scope-meter/  mode-switch/
      model-selector/  workspace-selector/  agent-status/  task-row/
      task-card/  step-row/  action-row/  menu/  dropdown/  tabs/
      approval-card/  state-dot/  progress/  toast/  notification/
      file-item/  skill-item/  modal/  tooltip/  chip/  scrubber/
      custody-pill/  controls/  table/  kbd/  empty-state/  error-panel/
    aperture/
      core/               Core.tsx, core-renderer.ts, core.worker.ts
      state-light/        StateLight.tsx
      lattice/            Lattice.tsx, ripple.ts, ripple.frag.glsl
      strike/             StrikeMark.tsx, strike.ts
    motion/               motion.ts (6.12), presets.ts, useReducedMotion.ts, raf.ts
    styles/               tokens.css, typography.css, reset.css, base.css
    stores/               workspace.ts, runs.ts, custody.ts, ui.ts, settings.ts,
                          perf.ts, notifications.ts
    ipc/                  client.ts, events.ts (16.3), commands.ts, schemas.ts
    commands/             registry.ts and one file per command group (12.9)
    workers/              search.worker.ts, text.worker.ts, image.worker.ts
    icons/custom/         *.svg
    a11y/                 announce.ts, focus.ts, regions.ts
    perf/                 tier.ts, frame-monitor.ts
    dev/                  mock-runtime/ (16.5), dev-panel/
  overlay/                overlay window renderer: CustodyFrame, Reticle, Halo, CustodyPill
  tests/                  unit/, e2e/, visual/, motion/
  .storybook/
```

Every component folder contains exactly: `Component.tsx`, `Component.module.css`, `Component.stories.tsx` (every state from section 13), and `Component.test.tsx` (behaviour plus an axe check).

### 16.3 Event contract

The agent runtime streams events to the main process, which validates them and forwards them to every window. The renderer projects them into the `runs` store.

```ts
// src/ipc/events.ts
type Id = string;
type Mode = 'ask' | 'plan' | 'act' | 'autopilot';
type Residency = 'local' | 'lan' | 'cloud';
type ActionKind = 'click' | 'type' | 'read' | 'write' | 'navigate' | 'command' | 'screenshot' | 'wait' | 'ask' | 'request';
type CustodyState = 'off' | 'permission' | 'ready' | 'agent' | 'user' | 'paused' | 'approval' | 'denied';
interface ErrorInfo { code: string; title: string; body: string; details?: string; retryable: boolean }
interface Target { label: string; app?: string; point?: { x: number; y: number; displayId: Id }; path?: string; url?: string }
interface PlanStep { stepId: Id; title: string; rationale?: string }
interface Output { outputId: Id; kind: 'file' | 'text' | 'link'; label: string; path?: string; url?: string }

interface Base { runId: Id; taskId: Id; workspaceId: Id; seq: number; at: string }

export type AgentEvent = Base & (
  | { type: 'run.started'; mode: Mode; modelId: Id; profileId: Id; origin: 'composer' | 'automation' | 'palette' }
  | { type: 'plan.proposed'; steps: PlanStep[] }
  | { type: 'plan.updated'; steps: PlanStep[]; reason: string }
  | { type: 'step.started'; stepId: Id; index: number; total: number }
  | { type: 'step.completed'; stepId: Id; status: 'done' | 'failed' | 'skipped'; error?: ErrorInfo }
  | { type: 'action.started'; actionId: Id; stepId: Id; kind: ActionKind; target: Target; residency: Residency; destructive: boolean }
  | { type: 'action.committed'; actionId: Id }
  | { type: 'action.completed'; actionId: Id; screenshotId?: Id; durationMs: number }
  | { type: 'action.failed'; actionId: Id; error: ErrorInfo; attempt: number; maxAttempts: number; retrying: boolean }
  | { type: 'approval.requested'; approvalId: Id; stepId: Id; actionClass: string; title: string; reason: string;
      payload: unknown; reversible: boolean; residency: Residency; relaxable: boolean }
  | { type: 'approval.resolved'; approvalId: Id; decision: 'approved' | 'denied' | 'expired' }
  | { type: 'message.agent'; messageId: Id; delta: string; final: boolean }
  | { type: 'question.asked'; questionId: Id; text: string; options?: string[] }
  | { type: 'checkpoint.created'; checkpointId: Id; stepId: Id; filesChanged: number }
  | { type: 'custody.changed'; custody: CustodyState; displayIds: Id[] }
  | { type: 'egress'; bytes: number; destination: string; modelId?: Id }
  | { type: 'run.paused'; by: 'user' | 'input' | 'approval' | 'error' }
  | { type: 'run.resumed' }
  | { type: 'run.completed'; outputs: Output[]; summary: string }
  | { type: 'run.failed'; error: ErrorInfo; stepId?: Id }
  | { type: 'run.stopped'; by: 'user' | 'policy' }
);

export type RuntimeCommand =
  | { type: 'run.launch'; intent: string; context: Id[]; mode: Mode; modelId: Id; profileId: Id; background: boolean }
  | { type: 'run.pause' | 'run.resume' | 'run.stop'; runId: Id }
  | { type: 'run.steer'; runId: Id; text: string; context: Id[] }
  | { type: 'approval.resolve'; approvalId: Id; decision: 'approved' | 'denied'; editedPayload?: unknown; remember?: boolean }
  | { type: 'custody.takeOver' | 'custody.handBack'; runId: Id }
  | { type: 'step.retry' | 'step.skip'; runId: Id; stepId: Id }
  | { type: 'checkpoint.restore'; runId: Id; checkpointId: Id }
  | { type: 'estimate.request'; intent: string; context: Id[]; mode: Mode };
```

**Projection rules**

1. `seq` increases by one per event within a run. The store ignores an event whose `seq` it has already applied (idempotent), and requests a replay from the last applied `seq` when it sees a gap or reconnects.
2. Events are buffered and applied once per animation frame (7.8, rule 8).
3. **Catch-up never animates.** Events older than 2 s (after a reconnect, opening a finished task, or a replay) are applied as final state with no Strikes, ripples, or staggers. Only live events animate.
4. The store is normalised: `runs[runId]` holds `stepIds`, `steps[stepId]` holds `actionIds`, `actions[actionId]` holds the action. Rows subscribe by id.

**Event to visual mapping** (what each event changes on screen):

| Event | Core | Step Track and rows | Live Surface and overlay | Elsewhere |
| --- | --- | --- | --- | --- |
| run.started | Thinking | Run Header appears (T6, T7) | Placeholder view | Agent Status, Running Now, Spine runs count |
| plan.proposed and plan.updated | Thinking | Steps stream in (T8); updates animate changed steps only |  | In Plan mode the plan becomes editable (13.13) |
| step.started | Executing, progress = completed steps / total | Node active, row expands |  | Top Chrome status "Running: step 2 of 5" |
| action.started | Executing | Action Row in progress with hairline (T9) | Target line updates; reticle lead if "Show each action before it happens" is on |  |
| action.committed | Strike (`spring.strike`) | Strike Mark draws (T10) | Reticle on the overlay | Strike sound if enabled |
| action.completed | Progress advances | Row completes (T11) | Screenshot swaps in |  |
| action.failed, retrying | No change | "Retry 1 of 2" chip |  |  |
| action.failed, final, or run.failed | Error flinch (T14) | Row and node red; recovery choices (14.3) | Frame corners flash red if custody ends | Error sound, notification per 14.5 |
| approval.requested | Waiting | Node amber | Frame amber; Custody Pill expands (T15) | Needs You, Approvals tab, notification, sound |
| approval.resolved | Back to Executing | Card compresses (T16) | Frame returns to agent colour |  |
| question.asked | Waiting |  |  | Steer Bar switches to Answer mode (10.6) |
| checkpoint.created |  | Checkpoint row | Scrubber checkpoint mark |  |
| custody.changed | Custody ring draws or clears |  | Custody Frame, Pill, halo (T26, 3.6) | Spine computer segment; global shortcuts registered or released |
| egress |  |  |  | Egress Tick and digit roll (3.7) |
| run.paused and run.resumed | Paused, then previous state |  | Dashed frame | Pill shows Resume and Stop |
| run.completed | Completed Seal (T13) | Rows settle | Frame turns seal and fades | Complete sound, hand-back, Summary (10.9) |
| run.stopped | Stopped |  | Frame removed | Stopped summary (10.9) |

### 16.4 Build order

Build in this order. Do not start a milestone until the previous one meets its done criteria. Screens are never built before their components exist in Storybook.

| Milestone | Scope | Done when |
| --- | --- | --- |
| M1 Foundations | `tokens.css`, `typography.css`, reset, `motion.ts`, icon set, tier detection and `data-tier`, shared animation-frame scheduler, `announce()`, Storybook with colour, type, and motion pages | Lint rejects a raw hex value; Storybook shows every token. |
| M2 Primitives | 13.1 to 13.4, 13.15 to 13.17, 13.19 to 13.21, 13.26 to 13.28, 13.31 to 13.35, each with every state as a story | Every story passes axe; visual baselines captured. |
| M3 Shell | Electron main (windows, title bars, GPU switches), Top Chrome, Rail, Stage, Inspector, Spine, routes, F6 regions, splitters, T2, T3, T19 | Shell works at 1180 x 720 and 2560 x 1440 on Windows and macOS. |
| M4 Aperture | Core (all states and sizes, worker renderer on Tier A, main thread on B and C), State Light, lattice and Wake Ripple, Strike and Strike Mark, reduced-motion versions | Motion QA checklist (17.3) passes for the Core. |
| M5 Command Center | Composer (command variant), Scope Meter, Mode Switch, Model Selector, Workspace Selector, pickers, sections, launch choreography against the mock runtime | 9.1 to 9.14 match; launch hits its timings. |
| M6 Mission Control | IPC and event contract, mock runtime scenarios, runs store, Step Track, Action Row, Live Surface views, Scrubber, Steer Bar, Now and Approvals tabs, Approval Card, completion and Summary | The 50-events-per-second scenario holds 55 fps on Tier A. |
| M7 Computer control | Overlay windows, Custody Frame, reticle, halo, Custody Pill with dodging, content protection, touch-to-pause, Computer screen, permission flows | Custody is correct in every state of 3.6 on every display. |
| M8 Other screens | Tasks, Files, Context, Workspaces and T20, Skills, Models with placement, Agents, Automations, Settings | Each screen's 18 points verified. |
| M9 Palette and system | Search worker, command registry, palette, shortcuts, shortcut sheet, notifications, toasts, sound | Palette budgets met with 10,000 items. |
| M10 Hardening | Performance budgets (7.9), frame monitor, Tiers B and C, accessibility pass, forced colours, full visual regression baselines | Section 17 acceptance criteria all pass. |

### 16.5 Mock runtime

A development-only module (`src/dev/mock-runtime`) replays scripted scenarios through the real IPC path, so every screen and animation can be built and tested without the agent. Scenarios are JSON files of timed events:

| Scenario | What it exercises |
| --- | --- |
| organise-downloads | Happy path: plan of 5 steps, 40 file actions, checkpoint, completion with outputs |
| expense-form | Computer control, custody, an email approval, hand-back |
| flaky-browser | Automatic retries, a final failure, Retry from checkpoint |
| long-run | 1,000 actions across 30 steps (memory and virtualisation) |
| stress | 50 events per second for 60 s (frame budget) |
| takeover | The user takes over mid-run, then hands back |
| offline-model | Cloud model unreachable, fallback to on-device |

The dev panel (Ctrl+Alt+Shift+D in development builds only) offers scenario selection, speed from 0.25 to 4 times, pause, and buttons to inject an approval, a question, or an error at any moment.

### 16.6 Coding rules

1. Components never import from `screens/`. Screens compose components; components compose primitives.
2. No raw colours, font sizes, radii, shadows, or durations. Only token variables and `motion.ts` presets.
3. Every animated component reads `useReducedMotion()` and `data-tier` through the shared hooks; no component checks hardware itself.
4. Stores change only through event projection (16.3) or named actions; components never mutate state directly.
5. Every row component is memoised and subscribes to its own entity by id.
6. Every user-visible string lives in `src/app/strings/en.ts` so copy can be reviewed and localised.
7. Every accessibility attribute named in sections 9 to 15 is part of the component's tests.

## 17. Quality assurance and acceptance

Quality is measured, not judged by taste. This section defines the test matrix, the visual and motion checklists, the definition of done, and the acceptance criteria that decide whether the redesign ships.

### 17.1 Test matrix

| Dimension | Values that must be tested |
| --- | --- |
| Operating systems | Windows 11 and Windows 10 22H2; macOS 14 on Apple Silicon and macOS 12 on Intel; Ubuntu 24.04 on X11 and on Wayland; Fedora (latest) |
| Graphics | Discrete GPU (for example NVIDIA RTX 3060), integrated GPU (Intel Iris Xe, Apple M1), no GPU (a virtual machine with the Microsoft Basic Render Driver or llvmpipe) |
| Displays | 1366 x 768 at 100%; 1920 x 1080 at 100% and 125%; 2560 x 1440 at 100%; 3840 x 2160 at 150% and 200%; a 14-inch Retina MacBook; 3440 x 1440 ultrawide; a 120 Hz display |
| Performance tiers | A, B, and C, each forced with the development flag `--force-tier=` |
| Preferences | Densities Compact, Default, Comfortable; Motion Full and Reduced; Contrast normal, increased, and Windows forced colours; UI zoom 90%, 100%, 125% |
| Scenarios | All mock runtime scenarios in 16.5, plus the real agent on the three core journeys |

### 17.2 Visual QA checklist

Run per screen and per component state. Each item is pass or fail.

| # | Check | How |
| --- | --- | --- |
| V1 | Every colour is a token | Stylelint passes; spot-check computed styles in DevTools on 10 elements per screen. |
| V2 | Only the 14 type tokens are used; weight 600 appears only in `type.title.s` and `type.caps.xs` | DevTools font inspection; grep for font-weight in CSS Modules. |
| V3 | Numbers, times, and sizes are mono with tabular figures | Visual check with a column of changing numbers. |
| V4 | Spacing is on the 5.5 scale; left edges align to the 12-column grid | Overlay a grid in the dev panel; measure 10 distances per screen, each within 1 px of spec. |
| V5 | Radius follows 5.6, including the nested-radius rule | Measure cards, inputs, and nested elements. |
| V6 | Lines are crisp at 125% and 150% scaling, with no blurred half-pixels | Zoomed screenshots of borders and dividers. |
| V7 | Glass appears only on the six surfaces in 5.9; Tiers B and C show the opaque fallback | Force each tier; inspect `backdrop-filter`. |
| V8 | Gradients appear only where section 0 allows | Grep CSS for `gradient`; visual scan. |
| V9 | Icons come only from Lucide and `src/icons/custom`, with the stroke per size in 5.12; no emoji anywhere | Grep imports; visual scan at 200% zoom. |
| V10 | Every component state matches its approved Storybook baseline | Screenshot diff at most 0.1% of pixels, on Windows and macOS. |
| V11 | Long content does not break layouts: 80-character names, deep paths, 6-digit counts, strings 35% longer than English | Storybook "stress" stories for each row and card. |
| V12 | Every screen has its empty, loading, and error states as specified in its points 10 to 12 | Walk each with the dev panel. |
| V13 | Focus is visible on every interactive element | Tab through each screen. |
| V14 | At 1366 x 768, every primary action is visible without horizontal scrolling | Screenshot each screen. |
| V15 | No layout shift during load of the shell and screens | Performance panel, layout shift entries at zero for the shell. |
| V16 | The surface ladder holds: no surface is darker than its parent, except input wells | Visual scan of each screen. |
| V17 | Workspace tint colours only the dot, the Rail group label, and the State Light neutral layer | Switch between all 8 tints. |
| V18 | Colour never carries meaning alone | View each screen in greyscale (dev panel toggle); every state still readable. |

### 17.3 Motion QA checklist

Record at 60 and 120 frames per second and review frame by frame.

| # | Check | How |
| --- | --- | --- |
| M1 | Durations are within 10% of spec for every transition in 6.7 and every choreography in 6.9, 11.4, and 12.6 | Frame counting on recordings; Performance panel timings. |
| M2 | Only `transform` and `opacity` animate (except where the spec names another property) | Paint flashing and Performance panel: no layout or paint work during animations. |
| M3 | No dropped frames: no frame longer than 20 ms at 60 Hz on Tier A reference hardware during any listed animation | Performance panel, Long Animation Frames. |
| M4 | Springs match their tokens: no overshoot where the spring has none, visible overshoot only for `spring.strike` | Compare recordings with the Storybook spring reference page. |
| M5 | Choreography rules in 6.6: container before content (40 ms), stagger (24 ms, first 8 items), one hero per event | Frame review of screen entries and launches. |
| M6 | Every animation is interruptible without jumps | Toggle the Inspector 10 times quickly; change Core states every 100 ms with the dev panel; switch workspaces twice in a row. |
| M7 | Shared-element transitions never show two copies or pop in z-order | Frame review of palette open, task launch, Rail indicator, tabs. |
| M8 | Loop budget: at most three continuous loops; loops stop offscreen and when the window is hidden | Performance recording with the window minimised shows zero frames. |
| M9 | Idle means still: no animation frames and under 0.5% CPU when nothing changes | Leave the Command Center idle for 60 s; measure. |
| M10 | Reduced motion follows every rule in 6.11 | Walk all screens and scenarios with Motion set to Reduced. |
| M11 | Tier B and C substitutions match 7.3 | Force each tier; replay the expense-form scenario. |
| M12 | Every Core state and every transition in the 6.8 table is correct, and Strikes respect the 160 ms rate limit | Dev panel Core playground plus the stress scenario. |
| M13 | Catch-up never animates (16.3, rule 3) | Reconnect mid-run; open a finished task. |
| M14 | Content the user is reading never moves (6.6, rule 5) | Scroll up during the long-run scenario; nothing above shifts. |
| M15 | Sound cues start within 30 ms of their visual event | Recording with audio. |

### 17.4 Definition of done

**A component is done when**: every state in section 13 has a Storybook story; it uses tokens and `motion.ts` presets only; it works fully by keyboard; axe reports no violations; it has reduced-motion and tier behaviour where relevant; its container-query behaviour (15.2) is implemented; its tests pass; its visual baseline is approved; and a reviewer has checked it line by line against its section.

**A screen is done when**: all 18 points of its specification are verified; its empty, loading, and error states work with the mock runtime; it passes the visual and motion checklists at 1180, 1440, 1920, and 2560 px wide; its shortcuts work and appear in the palette; it meets the performance budgets; and a screen reader walkthrough (NVDA or VoiceOver) completes its main tasks.

### 17.5 Acceptance criteria

The redesign ships only when every criterion passes.

**Control and trust**

| ID | Criterion |
| --- | --- |
| AC-01 | With SXCLAW controlling the computer and another app in front, Esc Esc gives the user control and pauses the run within 150 ms. |
| AC-02 | Ctrl+. stops a run within 300 ms, and no action commits after the stop is acknowledged. |
| AC-03 | Touch-to-pause (11.2) pauses the run within 100 ms of physical mouse or keyboard input. |
| AC-04 | Custody visuals are correct on every display for every state in 3.6 during the takeover and expense-form scenarios. |
| AC-05 | No approval can be granted by a keystroke aimed elsewhere: typing "a" in the Composer while an approval arrives approves nothing. |
| AC-06 | The overlay (frame, reticle, halo, pill) never appears in the agent's screen captures. |
| AC-07 | The Egress meter equals the sum of egress events, and stays at 0 B across every scenario when "Keep everything on-device" is on. |

**Comprehension**

| ID | Criterion |
| --- | --- |
| AC-08 | In a moderated test with 8 users, at least 7 answer "what is it doing, what is next, does it need you" correctly within 5 seconds of looking at Mission Control. |
| AC-09 | At least 7 of 8 users identify who controls the computer in a 1-second glance test. |
| AC-10 | A run's state is identical at every place it appears (Core, Agent Status, Rail Recent, Spine, Tasks row) at all times. |

**Performance**

| ID | Criterion |
| --- | --- |
| AC-11 | Every budget in 7.9 passes on Tier A reference hardware, and the Tier C budgets pass on a 4-core machine with no GPU. |
| AC-12 | The stress scenario holds at least 55 fps on Tier A and 45 fps on Tier B. |
| AC-13 | Idle and visible: under 0.5% CPU and zero animation frames. |
| AC-14 | Two forced GPU process crashes switch the session to Tier C with the toast from 7.2, and the app keeps working. |
| AC-15 | The GPU or CPU placement shown for a local model matches the backend actually used, in every test. |
| AC-16 | The global hotkey focuses the Composer within 120 ms; the palette opens within 80 ms at p95. |

**Visual and motion quality**

| ID | Criterion |
| --- | --- |
| AC-17 | Every Storybook state matches its approved baseline within 0.1% of pixels on Windows and macOS. |
| AC-18 | The visual QA checklist (17.2) and the motion QA checklist (17.3) pass completely. |
| AC-19 | Task launch and the Mission Control morph match the 6.9 timeline within 10%. The workspace switch feels complete within 600 ms. |

**Accessibility and layout**

| ID | Criterion |
| --- | --- |
| AC-20 | axe reports zero serious or critical issues on every screen and state. |
| AC-21 | Using only the keyboard, a tester completes the five core journeys: launch a task, approve an action, take over and hand back, find an old task's output, change the model. |
| AC-22 | The same five journeys succeed with NVDA on Windows and VoiceOver on macOS. |
| AC-23 | Reduced motion, increased contrast, and Windows forced colours all pass their rules in 6.11 and 15.1. |
| AC-24 | Every screen is fully usable at 1180 x 720, 1366 x 768, 1920 x 1080 at 125%, 2560 x 1440, and 3840 x 2160 at 150%, with no page-level horizontal scrolling and no clipped primary actions. |

**Consistency and completeness**

| ID | Criterion |
| --- | --- |
| AC-25 | Lint finds zero raw colour, size, or duration values outside the token files. |
| AC-26 | Every shortcut in 12.7 works and is listed in the palette and the shortcut sheet. |
| AC-27 | Every screen implements its empty, loading, and error states exactly as written. |
| AC-28 | A copy review finds no exclamation marks, only sentence case, and every error answering what, why, and what to do. |
| AC-29 | Installed size is at most 0.95 GB for the Standard installer and at most 2.0 GB for the Full offline installer (7.10). |
| AC-30 | A new user goes from first launch to a launched task in under 2 minutes while the on-device model downloads in the background. |
| AC-31 | Each v1 problem listed in section 2 has been confirmed against the real v1 app and verified as resolved in v2. |
