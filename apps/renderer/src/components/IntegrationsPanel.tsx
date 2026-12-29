import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NativeSelect } from '../primitives/Select'
import {
  Activity,
  Blocks,
  Check,

  CirclePlus,
  Copy as CopyIcon,
  FolderOpen,
  LoaderCircle,
  Plug,
  RefreshCw,
  X
} from 'lucide-react'
import {
  starterIds,
  integrationServerSchema,
  type IntegrationServer,
  type IntegrationState,
  type IntegrationInput
} from '@openassist/shared-contracts'
import './integrations.css'

type Scope = IntegrationServer['scope']
type Server = IntegrationState['servers'][number]
type Run = (request: IntegrationInput) => Promise<IntegrationState | undefined>
type Operation = Extract<IntegrationInput, { action: 'invoke' }>
const catalog: Record<(typeof starterIds)[number], string> = {
  docs: 'Docs · README and onboarding',
  files: 'Files · Read text',
  git: 'Git · Local changes',
  sqlite: 'SQLite · Tables and views',
  terminal: 'Terminal · CLI versions',
  docker: 'Docker · Running containers',
  github: 'GitHub · Public repositories',
  http: 'HTTP · Read web pages',
  browser: 'Browser · Inspect a page'
}
const blank = (scope: Scope): IntegrationServer => ({
  id: '',
  title: '',
  scope,
  target: '',
  transport: 'stdio',
  args: [],
  enabled: true,
  allowed: [],
  access: 'read'
})
const keyOf = (s: IntegrationServer) => s.scope + '.' + s.id
const tabs = { Servers: Plug, Plugins: Blocks, Activity: Activity }
type Tab = keyof typeof tabs

export function IntegrationsPanel() {
  const [active, setActive] = useState(false)
  return (
    <>
      <button
        type="button"
        className="sx-int-entry"
        title="Manage MCP servers, plugins and skills"
        aria-label="MCP & plugins"
        aria-haspopup="dialog"
        aria-expanded={active}
        onClick={() => setActive(true)}
      >
        <Plug size={15} aria-hidden="true" />
        <span>MCP &amp; plugins</span>
      </button>
      {active && createPortal(<Manager close={() => setActive(false)} />, document.body)}
    </>
  )
}

function Manager({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [tab, setTab] = useState<Tab>('Servers')
  const [scope, setScope] = useState<Scope>('global')
  const [state, setState] = useState<IntegrationState>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<IntegrationServer>()
  const [starter, setStarter] = useState<keyof typeof catalog>('docs')
  const [selected, setSelected] = useState('')
  const [operation, setOperation] = useState<Operation>()
  const [output, setOutput] = useState('')
  const [notice, setNotice] = useState('')
  const lock = useRef(false)
  const resultRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (output) resultRef.current?.scrollIntoView({ block: 'nearest' })
  }, [output])
  const run: Run = useCallback(async (input) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await window.desktopApi.integrations.manage(input)
      if (!response.ok) {
        setError(response.error)
        const latest = await window.desktopApi.integrations.manage({ action: 'list' })
        if (latest.ok) setState(latest.data)
        return
      }
      const data = response.data
      setState(data)
      setOutput(data.output ?? '')
      if (input.action === 'ping') setNotice('Server responded.')
      if (input.action === 'refresh') setNotice('Catalog refreshed.')
      return data
    } catch {
      setError('Could not load integrations. Check the configuration and reopen this panel.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    dialog.current?.showModal()
    void run({ action: 'list' }).then((data) => {
      if (data?.project) setScope('project')
    })
  }, [run])
  const changeTab = (value: Tab) => {
    setTab(value)
    setDraft(undefined)
    setOperation(undefined)
    setOutput('')
    setError('')
    setNotice('')
  }
  const servers = state?.servers ?? []
  const active = servers.find((s) => keyOf(s.config) === selected) ?? servers[0]
  const prepare = (server: IntegrationServer) => {
    changeTab('Servers')
    setDraft(server)
  }
  const save = async (server: IntegrationServer, token?: string) => {
    const data = await run({ action: 'save', server, ...(token !== undefined ? { token } : {}) })
    if (!data) return
    setSelected(keyOf(server))
    setDraft(undefined)
    setOperation(undefined)
    if (
      server.enabled &&
      server.transport === 'builtin' &&
      data.trusted &&
      !data.servers.find((s) => keyOf(s.config) === keyOf(server))?.connected
    )
      await run({ action: 'connect', id: server.id, scope: server.scope })
  }
  const exists = servers.some((s) => s.config.id === starter && s.config.scope === scope)
  return (
    <dialog ref={dialog} className="sx-int" aria-label="MCP and plugins" onCancel={close}>
      <header>
        <div>
          <strong>Integrations</strong>
          <small>{state?.project ?? 'No workspace open'}</small>
        </div>
        {busy && <LoaderCircle size={16} className="spin" aria-label="Working" />}
        <button aria-label="Reload integrations" disabled={busy} onClick={() => void run({ action: 'list' })}>
          <RefreshCw size={15} />
        </button>
        <button aria-label="Close integrations" onClick={close}>
          <X size={16} />
        </button>
      </header>
      <nav>
        {(Object.keys(tabs) as Tab[]).map((name) => {
          const Icon = tabs[name]
          return (
            <button key={name} disabled={busy} aria-pressed={tab === name} onClick={() => changeTab(name)}>
              <Icon size={15} />
              {name}
            </button>
          )
        })}
      </nav>
      {error && <aside role="alert">{error}</aside>}
      {notice && <aside role="status">{notice}</aside>}
      <fieldset disabled={busy}>
        {state && !state.trusted && (
          <p>Open a trusted project to connect servers or run tools. You can still manage global plugins.</p>
        )}
        {tab !== 'Activity' && !draft && (
          <div className="int-row">
            <label>
              Save to
              <NativeSelect value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
                <option value="global">All projects</option>
                <option disabled={!state?.project} value="project">
                  This project
                </option>
              </NativeSelect>
            </label>
            {tab === 'Servers' ? (
              <>
                <label className="int-fill">
                  Free starters
                  <NativeSelect
                    value={starter}
                    onChange={(e) => setStarter(e.target.value as keyof typeof catalog)}
                  >
                    {starterIds.map((k) => (
                      <option key={k} value={k}>
                        {catalog[k]}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <button
                  className="int-primary"
                  disabled={exists}
                  onClick={() =>
                    void save({
                      ...blank(scope),
                      transport: 'builtin',
                      target: starter,
                      id: starter,
                      title: catalog[starter].split(' · ')[0] ?? starter
                    })
                  }
                >
                  {exists ? 'Added' : 'Add starter'}
                </button>
                <button onClick={() => prepare(blank(scope))}>
                  <CirclePlus size={15} />
                  Custom server
                </button>
              </>
            ) : (
              <button className="int-primary" onClick={() => void run({ action: 'import', scope })}>
                <FolderOpen size={16} />
                Import folder
              </button>
            )}
          </div>
        )}
        {tab === 'Servers' &&
          (draft ? (
            <Editor initial={draft} servers={servers} cancel={() => setDraft(undefined)} save={save} />
          ) : (
            <>
              {!active ? (
                <section>
                  <h3>Start with your project README</h3>
                  <p>
                    Add Docs, select read_readme and review the request. Connected tools are available in
                    enabled agent sessions. You approve every call.
                  </p>
                </section>
              ) : (
                <div className="int-grid">
                  <div className="int-list">
                    {servers.map((s) => (
                      <button
                        key={keyOf(s.config)}
                        aria-pressed={s === active}
                        onClick={() => {
                          setSelected(keyOf(s.config))
                          setOperation(undefined)
                          setOutput('')
                          setError('')
                        }}
                      >
                        <b>{s.config.title}</b>
                        <small>
                          {s.config.scope} ·{' '}
                          {s.connected ? 'Connected' : s.config.enabled ? 'Offline' : 'Disabled'}
                        </small>
                      </button>
                    ))}
                  </div>
                  <section>
                    <ServerView
                      key={keyOf(active.config)}
                      server={active}
                      run={run}
                      prepare={prepare}
                      trusted={!!state?.trusted}
                      choose={(item) => {
                        setOperation(item)
                        setOutput('')
                      }}
                    />
                    {operation &&
                      active.connected &&
                      keyOf(active.config) === operation.scope + '.' + operation.id && (
                        <div className="int-call">
                          <label>
                            {operation.name} · JSON arguments
                            <textarea
                              value={operation.json}
                              maxLength={16000}
                              spellCheck={false}
                              onChange={(e) => setOperation({ ...operation, json: e.target.value })}
                            />
                          </label>
                          <button className="int-primary" onClick={() => void run(operation)}>
                            Review request
                          </button>
                          <button
                            onClick={() => {
                              setOperation(undefined)
                              setOutput('')
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                  </section>
                </div>
              )}
              <small>
                Starters use local tools or public pages. Custom servers run under their own terms. Only
                connect trusted free services.
              </small>
            </>
          ))}
        {tab === 'Plugins' && (
          <>
            <p>
              Choose a folder with SKILL.md, sxclaw.plugin.json or .claude-plugin/plugin.json. For project
              rules, choose a project folder with AGENTS.md or CLAUDE.md. Review the instructions before
              enabling.
            </p>
            {state?.plugins.map((plugin) => {
              const { id, scope } = plugin
              return (
                <section key={scope + '.' + id}>
                  <div className="int-row">
                    <div className="int-fill">
                      <h3>{plugin.name}</h3>
                      <small>
                        v{plugin.version} · {scope} · {plugin.enabled ? 'Enabled' : 'Disabled'}
                      </small>
                    </div>
                    <button
                      onClick={() =>
                        void run({ action: plugin.enabled ? 'disablePlugin' : 'enablePlugin', id, scope })
                      }
                    >
                      {plugin.enabled ? 'Disable' : 'Enable'}
                    </button>
                    {plugin.previous && (
                      <button onClick={() => void run({ action: 'rollback', id, scope })}>
                        Restore v{plugin.previous}
                      </button>
                    )}
                    <button
                      onClick={() => {
                        if (confirm('Remove this plugin and its linked servers?'))
                          void run({ action: 'removePlugin', id, scope })
                      }}
                    >
                      Remove
                    </button>
                  </div>
                  <p>{plugin.description}</p>
                  {plugin.warnings.map((w) => (
                    <p className="int-warn" key={w}>
                      {w}
                    </p>
                  ))}
                  {plugin.commands.map((c, i) => {
                    const reference = plugin.instructions[i]
                    return (
                      <div className="int-item" key={c}>
                        <Copy value={c} label={c} />
                        <small>
                          {reference?.automatic ? 'Matched to relevant tasks' : 'Slash command only'} ·{' '}
                          {reference?.description}
                        </small>
                        <details>
                          <summary>Review instructions</summary>
                          <pre>{reference?.body}</pre>
                        </details>
                      </div>
                    )
                  })}
                  {plugin.enabled && (
                    <>
                      {Object.entries(plugin.settings).map(([field, value]) => (
                        <label key={field} className="int-check">
                          <input
                            type="checkbox"
                            checked={value}
                            onChange={() => void run({ action: 'setting', id, scope, field, value: !value })}
                          />
                          {field}
                        </label>
                      ))}
                      {plugin.assets.map((a) => (
                        <img key={a.name} src={a.data} alt={a.name} />
                      ))}
                      {plugin.panels.map((p) => (
                        <div key={p.title}>
                          <h3>{p.title}</h3>
                          <p>{p.text}</p>
                        </div>
                      ))}
                      {plugin.suggestions.map((s) => (
                        <button key={s.id} onClick={() => prepare({ ...s, plugin: id, enabled: true })}>
                          Review server · {s.id}
                        </button>
                      ))}
                    </>
                  )}
                </section>
              )
            })}
          </>
        )}
        {tab === 'Activity' && (
          <>
            {state?.jobs.map((j) => (
              <section key={j.id}>
                <h3>Interrupted read · {j.label}</h3>
                <button onClick={() => void run({ action: 'resume', job: j.id })}>Review and retry</button>
                <button onClick={() => void run({ action: 'dismiss', job: j.id })}>Dismiss</button>
              </section>
            ))}
            {!state?.events.length && <p>No integration activity yet.</p>}
            {state?.events.map((e, i) => (
              <div key={i} className="int-event">
                <small>{new Date(e.at).toLocaleString()}</small>
                <span>{e.subject}</span>
                <b>{e.result}</b>
              </div>
            ))}
          </>
        )}
        {output && (
          <section ref={resultRef} aria-live="polite">
            <Copy value={output} label="Copy result" />
            <pre>{output}</pre>
          </section>
        )}
      </fieldset>
    </dialog>
  )
}

function ServerView({
  server,
  run,
  prepare,
  trusted,
  choose
}: {
  server: Server
  run: Run
  prepare: (s: IntegrationServer) => void
  trusted: boolean
  choose: (i: Operation) => void
}) {
  const { config, connected } = server
  const { id, scope, enabled } = config
  const act = (action: 'enable' | 'disable' | 'remove' | 'connect' | 'disconnect' | 'refresh' | 'ping') =>
    void run({ action, id, scope })
  return (
    <>
      <h3>{config.title}</h3>
      <small>
        {config.transport} · {config.target}
        {server.secret ? ' · Token stored' : ''}
      </small>
      <div className="int-buttons">
        {enabled && (
          <button
            className="int-primary"
            disabled={!trusted}
            onClick={() => act(connected ? 'disconnect' : 'connect')}
          >
            {connected ? 'Disconnect' : 'Connect'}
          </button>
        )}
        {connected && (
          <>
            <button onClick={() => act('ping')}>Ping</button>
            <button onClick={() => act('refresh')}>Refresh</button>
          </>
        )}
        <button onClick={() => prepare(config)}>Edit</button>
        <button onClick={() => act(enabled ? 'disable' : 'enable')}>{enabled ? 'Disable' : 'Enable'}</button>
        <button
          onClick={() => {
            if (confirm('Remove this server and its stored token?')) act('remove')
          }}
        >
          Remove
        </button>
      </div>
      {server.error && <p className="int-warn">{server.error}</p>}
      {connected && (
        <>
          <p>
            Select tools to share with your AI.{' '}
            {config.access === 'read'
              ? 'Only tools marked read-only can be selected.'
              : 'Review every operation, including writes.'}
          </p>
          {(['tool', 'resource', 'prompt'] as const).flatMap((kind) =>
            server[(kind + 's') as 'tools' | 'resources' | 'prompts'].map((item) => {
              const selected = config.allowed.includes(item.name)
              const blocked =
                kind === 'tool' && (!item.schema || (!item.readOnly && config.access === 'read'))
              return (
                <div className="int-item" key={kind + '.' + item.name}>
                  <div className="int-row">
                    <label className="int-check int-fill">
                      {kind === 'tool' && (
                        <input
                          type="checkbox"
                          checked={selected && !blocked}
                          disabled={blocked}
                          onChange={() =>
                            void run({
                              action: 'save',
                              server: {
                                ...config,
                                allowed: selected
                                  ? config.allowed.filter((x) => x !== item.name)
                                  : [...config.allowed, item.name]
                              }
                            })
                          }
                        />
                      )}
                      {item.name}
                    </label>
                    <button
                      disabled={blocked || (kind === 'tool' && !selected)}
                      onClick={() =>
                        choose({ action: 'invoke', id, scope, kind, name: item.name, json: '{}' })
                      }
                    >
                      {kind === 'tool' ? 'Try tool' : kind === 'prompt' ? 'Get prompt' : 'Read'}
                    </button>
                  </div>
                  <small>
                    {kind} · {item.description}
                  </small>
                  {item.schema && (
                    <details>
                      <summary>Arguments</summary>
                      <pre>{JSON.stringify(JSON.parse(item.schema), null, 2)}</pre>
                    </details>
                  )}
                </div>
              )
            })
          )}
        </>
      )}
    </>
  )
}

function Editor({
  initial,
  servers,
  save,
  cancel
}: {
  initial: IntegrationServer
  servers: Server[]
  save: (s: IntegrationServer, token?: string) => Promise<void>
  cancel: () => void
}) {
  const [data, set] = useState(initial)
  const [token, setToken] = useState('')
  const [clear, setClear] = useState(false)
  const [args, setArgs] = useState(initial.args.join('\n'))
  const existing = servers.find((s) => s.config === initial)
  const parsed = integrationServerSchema.safeParse({
    ...data,
    args: data.transport === 'stdio' ? args.split('\n').filter(Boolean) : []
  })
  const collision = servers.some((s) => s !== existing && keyOf(s.config) === keyOf(data))
  return (
    <section>
      <h3>
        {existing ? 'Edit server' : 'Custom server'} · {data.scope}
      </h3>
      <div className="int-row">
        <label className="int-fill">
          Server ID
          <input
            disabled={!!existing}
            placeholder="my-server"
            value={data.id}
            onChange={(e) => set({ ...data, id: e.target.value })}
          />
        </label>
        <label className="int-fill">
          Display name
          <input value={data.title} onChange={(e) => set({ ...data, title: e.target.value })} />
        </label>
        <label>
          Access
          <NativeSelect
            value={data.access}
            onChange={(e) => set({ ...data, access: e.target.value as IntegrationServer['access'] })}
          >
            <option value="read">Read-only tools</option>
            <option value="review">Include write tools</option>
          </NativeSelect>
        </label>
      </div>
      {data.transport !== 'builtin' && (
        <>
          <label>
            Connection
            <NativeSelect
              value={data.transport}
              onChange={(e) =>
                set({ ...data, transport: e.target.value as IntegrationServer['transport'], target: '' })
              }
            >
              <option value="stdio">Local executable · stdio</option>
              <option value="http">Streamable HTTP</option>
            </NativeSelect>
          </label>
          <label>
            {data.transport === 'stdio' ? 'Absolute executable path' : 'HTTPS or loopback URL'}
            <input value={data.target} onChange={(e) => set({ ...data, target: e.target.value })} />
          </label>
          {data.transport === 'stdio' ? (
            <label>
              Arguments · one per line, no secrets
              <textarea value={args} onChange={(e) => setArgs(e.target.value)} />
            </label>
          ) : (
            <>
              <label>
                Bearer token · optional
                <input
                  type="password"
                  autoComplete="off"
                  disabled={clear}
                  value={token}
                  placeholder={existing?.secret ? 'Stored in vault' : 'Stored only in the device vault'}
                  onChange={(e) => setToken(e.target.value)}
                />
              </label>
              {existing?.secret && (
                <label className="int-check">
                  <input type="checkbox" checked={clear} onChange={() => setClear(!clear)} />
                  Forget stored token
                </label>
              )}
            </>
          )}
        </>
      )}
      <small>
        {collision
          ? 'Choose an unused ID.'
          : parsed.success
            ? 'Connect manually after saving to review the destination.'
            : 'Use a lowercase ID starting with a letter, a name and a valid target.'}
      </small>
      <button
        className="int-primary"
        disabled={!parsed.success || collision}
        onClick={() => {
          if (parsed.success)
            void save(parsed.data, data.transport === 'http' ? (clear ? '' : token || undefined) : undefined)
        }}
      >
        Save server
      </button>
      <button onClick={cancel}>Cancel</button>
    </section>
  )
}

function Copy({ value, label }: { value: string; label: string }) {
  const [status, set] = useState('')
  return (
    <button
      onClick={() =>
        void navigator.clipboard.writeText(value).then(
          () => set('Copied'),
          () => set('Copy failed')
        )
      }
    >
      {status === 'Copied' ? <Check size={14} /> : <CopyIcon size={14} />}
      {status || label}
    </button>
  )
}
