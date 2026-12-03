# Custom select migration report

## Scope and verification

The follow-up after the provider limit staged the work: Select/NativeSelect foundation and focused tests first, then a narrow mechanical migration of the previously inventoried nonreserved files. **51 controls in 19 owned files are migrated.** Each edit round-tripped exactly to its baseline after removing the new import and restoring tag names; business handlers and options were unchanged. Reserved migrations were completed by peers. The AST gate now reports **zero native select controls** in renderer production source.

Implemented files:

- `apps/renderer/src/primitives/Select.tsx`: custom listbox, typed data API, JSX option compatibility, grouping, filtering, disabled/empty/multiple modes, form values/reset/required validation, keyboard and IME handling.
- `apps/renderer/src/primitives/Menu.tsx`: retained the already-written menu/submenu portal, keyboard, presence and positioning work.
- `apps/renderer/src/primitives/menuPopover.ts`: modal-local manual top-layer portal host, presence cleanup/cancellation, viewport positioning, ResizeObserver/scroll updates and Tab traversal.
- `apps/renderer/src/primitives/menuModel.ts`: anchor-aware placement and buffered/repeated-letter navigation helpers; original helpers preserved.
- `apps/renderer/src/primitives/select-menu.css`: component-imported token-based styles, entry/exit states, reduced motion and bounded option stagger.
- `apps/renderer/src/primitives/Select.test.ts`: nine focused unit/static-render tests.
- `scripts/check-native-selects.mjs` and `apps/renderer/src/primitives/selectInventory.test.ts`: AST source gate with exact location diagnostics; comments, examples and option-as-data JSX do not create false positives.
- `tests/ui/select-menu.html`, `tests/ui/select-menu.tsx`, `tests/ui/select-menu.spec.ts`: standalone GUI fixture/spec covering form values/reset/required, numeric conversions, multiple selection, modal Escape/Tab, search editing, empty results, long-list scrolling, viewport bounds, rapid reopen and submenus. No real desktop API or account/provider calls.

Verification actually run:

- Focused Vitest: **21/21 passing** (`Select.test.ts`: nine; existing `menuModel.test.ts`: nine; `selectInventory.test.ts`: three).
- `node scripts/check-native-selects.mjs`: **PASS: renderer contains zero native select controls.**
- Strict focused TypeScript with exact optional properties: **passed**, covering Select, Menu, menuPopover, menuModel and Select tests.
- Full renderer `tsc --noEmit -p apps/renderer/tsconfig.json`: **passed** after peer changes settled and the inventory test gained file-local Node typings (no tsconfig edit).
- GUI fixture and spec strict TypeScript check: **passed**.
- Parent GUI run: **4/4 passed** (8.2s) after fixing the standalone fixture import and scoping its status assertion. Covered real form values/reset, modal keyboard search/Escape/Tab, viewport placement/reopen and submenu activation. Evidence: `docs/implementation/reliability-upgrade-2026-11-10/select-gui-3.log`.
- Parent production Chat/IDE GUI run: **2/2 passed**, plus multi-window/setup journeys **14/14 passed**. No real account/provider action or installed-app replacement was performed.

## Integration API

From a renderer `components` or `code` file:

```tsx
import { NativeSelect } from '../primitives/Select'

<NativeSelect aria-label="Speed" value={speed}
  onChange={(event) => setSpeed(Number(event.currentTarget.value))}>
  <option value={1}>1×</option>
  <option value={2}>2×</option>
</NativeSelect>
```

Replace opening and closing `select` tags only; preserve existing props, conversion expressions, handlers and option/optgroup JSX. Options are parsed as data: no native select, option or optgroup DOM is rendered. Fragments, arrays, conditional children, numeric/implicit values, labels, titles, hidden/disabled groups and default selections are parsed. Unsupported custom child components deliberately throw `NativeSelect children must be option, optgroup, or Fragment elements` rather than silently losing options.

`NativeSelectProps` accepts React `SelectHTMLAttributes<HTMLSelectElement>` plus `searchable` and `placeholder`. Numeric native `size` is accepted but does not force a native always-visible listbox. It does not expose an HTMLSelectElement ref: there is no such DOM node. The compatibility change target is a read snapshot/proxy, not a mutable native select. Do not depend on `instanceof HTMLSelectElement` or mutate its options.

`onChange` receives matching `target` and `currentTarget`, both referring to the trigger-backed snapshot, with string `value`, `selectedIndex`, document-order `options`/`selectedOptions`, iterable collections with `item`/`namedItem`, and `name`/`multiple`/`required`/`form` access. Native selectedOptions snapshots are data records, not HTMLOptionElement DOM nodes. Cancellation methods delegate to the originating event. New code should use the typed API instead:

```tsx
import { Select } from '../primitives/Select'
<Select label="Mode" options={[{ value: 'ask', label: 'Ask' }]}
  value={mode} onValueChange={(next: string) => setMode(next)} />
<Select label="Tools" multiple options={toolOptions}
  value={tools} onValueChange={(next: string[]) => setTools(next)} />
```

`Select` also retains its legacy data `onChange(value)` callback. Options support `group`, optional distinct `groupId`, `disabled`, `hidden`, `title`, and `icon`. Use `triggerProps` for additional ARIA/style/DOM handlers; `id`, `name`, `form`, `required`, `disabled`, and `autoFocus` are direct props.

## Modal coordination

Popup roots declare `data-ap-dropdown-popup="true"`. The parent confirmed its `useDialogFocus` window capture guard has been added so dropdown Escape and Tab are not consumed by the enclosing dialog. This worker did not edit `useDialogFocus`.

Hosts remain within the nearest dialog DOM subtree and use manual popover top-layer promotion where supported, preventing clipping by transformed or overflow-constrained dialog panels. Escape restores the trigger; Tab closes and advances from the trigger, wrapping inside a modal. These runtime interactions still require GUI validation.

## Owned migration coverage

All 51 native controls in the following 19 files were migrated by this worker:

- `apps/renderer/src/environment/ToolchainSelectionsPanel.tsx` — 2 controls.
- `apps/renderer/src/environment/PinVersionDialog.tsx` — 1.
- `apps/renderer/src/dev/mock-runtime/MockRuntimePanel.tsx` — 2.
- `apps/renderer/src/runs/RunLedgerPanel.tsx` — 2.
- `apps/renderer/src/components/MemoryItemsPanel.tsx` — 1.
- `apps/renderer/src/components/HomeSettingsPanels.tsx` — 4.
- `apps/renderer/src/code/CodeAndroidPanel.tsx` — 7.
- `apps/renderer/src/code/CodeBuildPanel.tsx` — 1.
- `apps/renderer/src/code/CodeDebugPanel.tsx` — 9.
- `apps/renderer/src/code/CodeDesignerView.tsx` — 1.
- `apps/renderer/src/code/CodeExtensionConfiguration.tsx` — 1.
- `apps/renderer/src/code/CodeMarketplace.tsx` — 2.
- `apps/renderer/src/code/CodeOutputPanel.tsx` — 1.
- `apps/renderer/src/code/CodeSettingsPanel.tsx` — 5.
- `apps/renderer/src/code/CodeTerminalPanel.tsx` — 1.
- `apps/renderer/src/code/CodeTestsPanel.tsx` — 1.
- `apps/renderer/src/code/CtestExplorer.tsx` — 2.
- `apps/renderer/src/code/DevelopmentProjectsPanel.tsx` — 7.
- `apps/renderer/src/code/SavedRunConfigDialog.tsx` — 1.

The baseline `components/ModelMenu.tsx` text match was a comment about native selects, not an actual native control.

## Reserved files: parent/peer-owned

Do not edit from this workstream. These baseline native sites were reserved for peers and are now absent from the passing global source inventory:

- `apps/renderer/src/components/ChatPane.tsx` — 3 baseline controls; `../primitives/Select` import.
- `apps/renderer/src/components/ProviderSettings.tsx` — 1; same import.
- `apps/renderer/src/components/PanelContent.tsx` — 5; same import.
- `apps/renderer/src/code/CodeAIDock.tsx` — 1; same import.
- `apps/renderer/src/code/CodeAgentPanel.tsx` — 1; same import.

Other expressly reserved paths were not edited: `useChat.ts`, `components/AgentRail.tsx`, `ModelSetupDialog.tsx`, `code/ai-store.ts`, `code/CodeTopBar.tsx`, `code/CodeLanguagesPanel.tsx`, and `code/WorkspaceTrustFlow.tsx`. Main, preload, general styles.css and shared-contracts/index.ts were not edited.

## Unconverted sites

None in the passing renderer production-source AST inventory. This does not claim visual/interaction acceptance.

## Follow-up acceptance work

1. Parent runs GUI/e2e coverage for modal Escape/Tab ownership, focus restore, search editing/IME, scroll-active, dynamic disabled/empty groups, multiple/FormData/reset/required forms, viewport flip/clamp, submenu navigation and rapid exit/reopen cancellation.
2. Verify inherited control layout in migrated panels: old CSS selectors targeting the literal native tag no longer match the custom trigger.
3. Re-run the full renderer typecheck and relevant existing UI specs after peer changes settle.
4. Keep the zero-native gate enabled through `selectInventory.test.ts` or `node scripts/check-native-selects.mjs`.
