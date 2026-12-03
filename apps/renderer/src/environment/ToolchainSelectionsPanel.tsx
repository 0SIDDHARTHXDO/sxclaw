import { NativeSelect } from "../primitives/Select"
import { useEnvironmentStore } from './environmentStore'
import { useCallback, useEffect, useState } from 'react'
import { FolderOpen, RefreshCw, RotateCcw, Wrench } from 'lucide-react'
import { toolchainRoleSchema, type ToolchainRole, type ToolchainScope, type ToolchainSelectionState } from '@openassist/shared-contracts'

const LABELS: Record<ToolchainRole, string> = {
  dotnet: '.NET SDK / runtime', msvc: 'Visual Studio C++ (x64)', cmake: 'CMake', ninja: 'Ninja',
  clang: 'LLVM / Clang', clangd: 'C++ language server (clangd)', gcc: 'GCC / MinGW', netcoredbg: 'NetCoreDbg', 'lldb-dap': 'LLDB-DAP', gdb: 'GDB',
  jdk: 'Java Development Kit', 'android-sdk': 'Android SDK', flutter: 'Flutter SDK'
}
export function ToolchainSelectionsPanel(): React.JSX.Element {
  const [state, setState] = useState<ToolchainSelectionState | null>(null)
  const [scope, setScope] = useState<ToolchainScope>('workspace')
  const [role, setRole] = useState<ToolchainRole>('dotnet')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const result = await window.desktopApi.env.toolchainSelections()
      if (result.ok) { setState(result.data); if (result.data.workspace === null) setScope('user') }
      else setError(result.error.message)
    } catch (e) { setError(e instanceof Error ? e.message : 'Toolchain settings could not be read.') }
  }, [])
  useEffect(() => { void load(); return window.desktopApi.workspace.onChanged(() => { void load() }) }, [load])
  const action = async (operation: 'selectToolchain' | 'resetToolchain' | 'revalidateToolchain'): Promise<void> => {
    setBusy(true); setError(null)
    try {
      const result = await window.desktopApi.env[operation]({ role, scope })
      if (result.ok) { setState(result.data); await useEnvironmentStore.getState().compose(result.data.workspace) }
      else setError(result.error.message)
    } catch (e) { setError(e instanceof Error ? e.message : 'The toolchain operation failed.') }
    finally { setBusy(false) }
  }
  const current = state?.entries.find((entry) => entry.role === role)
  return <section className="toolchain-selections" aria-label="Existing toolchain installations" aria-busy={busy}>
    <header><Wrench size={14}/><strong>Existing installations</strong><span>No downloads</span></header>
    <p>Select SDKs and compilers already on this computer. Workspace selections take precedence over user selections; invalid selections never fall back silently.</p>
    <div className="toolchain-selection-fields">
      <label>Tool<NativeSelect aria-label="Toolchain type" value={role} onChange={(e) => setRole(e.target.value as ToolchainRole)} disabled={busy}>
        {toolchainRoleSchema.options.map((value) => <option key={value} value={value}>{LABELS[value]}</option>)}
      </NativeSelect></label>
      <label>Save for<NativeSelect aria-label="Toolchain scope" value={scope} onChange={(e) => setScope(e.target.value as ToolchainScope)} disabled={busy}>
        <option value="workspace" disabled={state?.workspace === null}>This workspace</option><option value="user">All workspaces</option>
      </NativeSelect></label>
    </div>
    <div className="toolchain-selection-status" data-source={current?.source ?? 'auto'} data-role={role}>
      <strong>{busy ? 'Validating installation…' : current?.selection === null || current === undefined ? 'Auto detect' : current.selection.state === 'invalid' ? 'Verification failed' : current.selection.state === 'partial' ? 'Partially ready' : 'Installation validated'}</strong>
      <span>{current?.source === 'workspace' ? 'Workspace override' : current?.source === 'user' ? 'User selection' : 'Using existing automatic discovery'}</span>
      {current?.selection != null && <><code title={current.selection.path}>{current.selection.path}</code><span>{current.selection.version ?? 'Version not reported'} · {current.selection.architecture}</span>{current.selection.details.map((detail) => <p key={detail}>{detail}</p>)}</>}
    </div>
    {error !== null && <p role="alert" className="toolchain-selection-error">{error}</p>}
    <div className="toolchain-selection-actions">
      <button type="button" onClick={() => { void action('selectToolchain') }} disabled={busy}><FolderOpen size={13}/>Select existing installation</button>
      <button type="button" onClick={() => { void action('revalidateToolchain') }} disabled={busy || current?.selection == null}><RefreshCw size={13}/>Revalidate</button>
      <button type="button" onClick={() => { void action('resetToolchain') }} disabled={busy || current?.selection == null}><RotateCcw size={13}/>Reset selection</button>
    </div>
    <details><summary>Configured toolchains</summary>
      {(state?.entries ?? []).filter((entry) => entry.selection !== null).map((entry) => <p key={entry.role}><strong>{LABELS[entry.role]}</strong> · {entry.source} · {entry.selection?.state}<br/><code>{entry.selection?.path}</code></p>)}
      {state?.entries.every((entry) => entry.selection === null) && <p>No explicit selections. Existing automatic detection is active.</p>}
    </details>
    {(role === 'lldb-dap' || role === 'gdb' || role === 'clangd') && <details><summary>Compatibility &amp; installation approval</summary>
      <p>{role === 'clangd' ? 'A real CMake Ninja/Make compilation database is required. Exact MSVC commands are preserved; query-driver execution and workspace clangd configuration are disabled. Connected does not mean semantic acceptance passed.' : 'Native targets need compatible architecture and matching symbols. GDB requires a working Python/DAP interpreter, not just version 14+. A transport handshake or matching PDB is not runtime verification.'}</p>
      <p>No installation is authorized. The focused approval plan is docs/implementation/SESSION_T_INSTALLATION_APPROVAL_PLAN.md. Archive extraction can avoid global PATH changes; package contents and functional acceptance must still be verified.</p>
      <details><summary>View installation approval plan</summary>
        <p>{role === 'clangd' ? 'Smallest C++ language-server candidate: official clangd-windows-23.1.0.zip, Windows x64, API-reported 29,690,805 bytes. Official packaging includes bin/clangd.exe and lib/clang resources.' : role === 'lldb-dap' ? 'Native debugger candidate: official clang+llvm-23.1.5-x86_64-pc-windows-msvc archive. API-reported xz size 901,309,624 bytes; zstd size 276,368,249 bytes. Versioned release build/install scripts include bin/lldb-dap.exe; the actual archive was not downloaded or inspected.' : 'GDB14+ with Python/DAP is an alternative for compatible GCC/DWARF targets, not a replacement for MSVC/PDB. No exact Windows GDB distribution has been approved.'}</p>
        <p>Revalidate official release availability, digest, archive contents, runtime dependencies and current free space before approval. Installed footprint is unmeasured. User-local extraction can avoid global PATH and administrator access. Preserve license notices and package layout.</p>
        <p>{role === 'gdb' ? 'GDB uses GPLv3-or-later.' : 'LLVM/LLDB/clangd use Apache-2.0 WITH LLVM-exception.'} No download or license acceptance is authorized. After explicit approval, select the exact existing binary here and run real project acceptance. Rollback removes only the newly approved extraction after stopping its sessions and resetting this selection.</p>
      </details>
      <button className="code-text-button" onClick={() => { void window.desktopApi.app.openExternal(role === 'clangd' ? 'https://clangd.llvm.org/installation' : role === 'gdb' ? 'https://sourceware.org/gdb/current/onlinedocs/gdb.html/Debugger-Adapter-Protocol.html' : 'https://lldb.llvm.org/use/lldbdap.html').then((result) => { if (!result.ok) setError(result.error.message) }) }}>Open official documentation</button>
    </details>}
    <p>Reset removes the selection at the chosen scope. Resetting a workspace override inherits the user selection, if any. Validation probes executable identity and, for native adapters, DAP transport without launching a target. It does not run a build or installer.</p>
  </section>
}
