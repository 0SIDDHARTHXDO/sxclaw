import type { Skill, SkillInstallInput } from '@openassist/shared-contracts'
import {
  Bot,
  CheckCircle2,
  Download,
  FolderOpen,
  GitBranch,
  KeyRound,
  LoaderCircle,
  Play,
  Search,
  ShieldCheck,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { skillErrorToSx, type SkillOp } from './settingsErrorModel'
import { useDialogFocus } from '../useDialogFocus'
import { useShellStore } from '../store'
import { fill } from '../fill-template'

type LocalizedText = Record<keyof typeof en, string>

function sourceLabel(skill: Skill, text: LocalizedText): string {
  if (skill.source === 'github') return 'GitHub'
  if (skill.source === 'zip') return text.skillSourceZip
  if (skill.source === 'builtin') return text.skillSourceBuiltin
  return text.skillSourceLocal
}

function shortIntegrity(integrity: string): string {
  return `${integrity.slice(0, 12)}...${integrity.slice(-8)}`
}

export function SkillsPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const [skills, setSkills] = useState<readonly Skill[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<OpError<SkillOp> | null>(null)
  const [installOpen, setInstallOpen] = useState(false)
  const [installKind, setInstallKind] = useState<'folder' | 'zip' | 'github'>('folder')
  const [installReference, setInstallReference] = useState('')
  const [configuring, setConfiguring] = useState<Skill | null>(null)
  const [environmentValues, setEnvironmentValues] = useState<Record<string, string>>({})
  const [runOutput, setRunOutput] = useState<string | null>(null)
  // Make the three skill dialogs (install / configure / run-output) behave modally
  // to match their aria-modal declaration: focus in, Tab trapped, Escape closes.
  const installRef = useRef<HTMLElement>(null)
  const configureRef = useRef<HTMLElement>(null)
  const outputRef = useRef<HTMLElement>(null)
  useDialogFocus(installOpen, () => setInstallOpen(false), installRef)
  useDialogFocus(configuring !== null, () => setConfiguring(null), configureRef)
  useDialogFocus(runOutput !== null, () => setRunOutput(null), outputRef)
  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const errorRecord = useMemo(
    () => (error === null ? null : skillErrorToSx(error, text)),
    [error, text]
  )

  // The Command Line's "Install skill" row (§397) opens the Skills tab and raises this
  // transient intent; this panel lazy-mounts with that tab, so the effect opens the
  // SAME install dialog the header button opens on mount (or when the flag flips while
  // mounted) then clears it so re-opening the tab later never re-triggers it.
  const skillInstallIntent = useShellStore((state) => state.skillInstallIntent)
  const setSkillInstallIntent = useShellStore((state) => state.setSkillInstallIntent)
  useEffect(() => {
    if (!skillInstallIntent) return
    setInstallOpen(true)
    setSkillInstallIntent(false)
  }, [skillInstallIntent, setSkillInstallIntent])

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    const result = await window.desktopApi.skills.list()
    if (result.ok) {
      setSkills(result.data)
      setError(null)
    } else {
      setError(opError('load', result.error))
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const visibleSkills = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase()
    if (normalized.length === 0) return skills
    return skills.filter((skill) =>
      [skill.id, skill.manifest.title, skill.manifest.description, ...skill.manifest.tags]
        .some((value) => value.toLocaleLowerCase().includes(normalized))
    )
  }, [query, skills])

  const execute = async (id: string, op: SkillOp, action: () => Promise<void>): Promise<void> => {
    setBusyId(id)
    setError(null)
    try {
      await action()
    } catch (caught) {
      setError(opError(op, caught))
    } finally {
      setBusyId(null)
    }
  }

  const install = async (): Promise<void> => {
    const reference = installReference.trim()
    if (reference.length === 0) {
      setError(opError('install', installKind === 'github' ? text.skillNeedGithubUrl : text.skillNeedPath))
      return
    }
    const input: SkillInstallInput = installKind === 'github'
      ? { kind: 'github', url: reference }
      : { kind: installKind, path: reference }
    await execute('install', 'install', async () => {
      const result = await window.desktopApi.skills.install(input)
      if (!result.ok) throw result.error
      setInstallReference('')
      setInstallOpen(false)
      await load()
    })
  }

  const toggle = async (skill: Skill): Promise<void> => {
    await execute(skill.id, 'toggle', async () => {
      const result = await window.desktopApi.skills.toggle({ id: skill.id, enabled: !skill.enabled })
      if (!result.ok) throw result.error
      await load()
    })
  }

  const selectForAgent = async (skill: Skill, selected: boolean): Promise<void> => {
    await execute(skill.id, 'select', async () => {
      const result = await window.desktopApi.skills.selectAgent({ id: skill.id, selected })
      if (!result.ok) throw result.error
      await load()
    })
  }

  const saveEnvironment = async (): Promise<void> => {
    if (configuring === null) return
    await execute(configuring.id, 'configure', async () => {
      for (const requirement of configuring.manifest.requiredEnv) {
        const value = environmentValues[requirement.name]?.trim()
        if (value === undefined || value.length === 0) {
          if (!requirement.optional && configuring.missingEnv.includes(requirement.name)) {
            throw fill(text.skillMissingConfig, { name: requirement.name })
          }
          continue
        }
        const result = await window.desktopApi.skills.configureEnv({
          id: configuring.id,
          name: requirement.name,
          value
        })
        if (!result.ok) throw result.error
      }
      setEnvironmentValues({})
      setConfiguring(null)
      await load()
    })
  }

  const run = async (skill: Skill): Promise<void> => {
    await execute(skill.id, 'run', async () => {
      const result = await window.desktopApi.skills.run({ id: skill.id })
      if (!result.ok) throw result.error
      const output = [result.data.stdout, result.data.stderr].filter(Boolean).join('\n').trim()
      setRunOutput(output.length > 0 ? output : fill(text.skillFinishedExit, { code: String(result.data.exitCode) }))
    })
  }

  const uninstall = async (skill: Skill): Promise<void> => {
    await execute(skill.id, 'uninstall', async () => {
      const result = await window.desktopApi.skills.uninstall({ id: skill.id })
      if (!result.ok) throw result.error
      await load()
    })
  }

  return <>
    <div className="panel-section-title">
      <div><small>{text.skillEyebrow}</small><h2>{text.skills}</h2></div>
      <button className="icon-square" aria-label={text.skillInstallTitle} title={text.skillInstallTitle} onClick={() => setInstallOpen(true)}>
        <Upload size={15} />
      </button>
    </div>
    <p className="panel-description">{text.skillDescription}</p>
    <div className="panel-callout">
      <ShieldCheck size={17} />
      <span><strong>{text.skillCalloutTitle}</strong><small>{text.skillCalloutBody}</small></span>
    </div>
    <div className="panel-search">
      <Search size={14} />
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={text.skillSearch} aria-label={text.skillSearch} spellCheck={false} />
    </div>
    {errorRecord !== null && (
      <ErrorAnatomy
        key={`${errorRecord.what}\u0000${errorRecord.why}`}
        error={errorRecord}
        chrome={errorChrome}
      />
    )}
    {loading && <p className="tutorial-loading" role="status"><LoaderCircle size={13} className="spin" /> {text.skillLoading}</p>}
    {!loading && visibleSkills.length === 0 && <div className="schedule-empty skills-empty">
      <Bot size={28} />
      <h3>{text.skillEmptyTitle}</h3>
      <p>{text.skillEmptyBody}</p>
    </div>}
    <div className="skills-manager-list">
      {visibleSkills.map((skill) => {
        const busy = busyId === skill.id
        return <article key={skill.id} className="skill-manager-card" data-disabled={!skill.enabled}>
          <header>
            <span className="skill-icon"><Bot size={17} /></span>
            <span><strong>{skill.manifest.title}</strong><small>{skill.id} · v{skill.manifest.version}</small></span>
            <button disabled={busy} aria-label={skill.enabled ? text.skillDisableAria : text.skillEnableAria} onClick={() => void toggle(skill)}>
              {skill.enabled ? <ToggleRight size={22} /> : <ToggleLeft size={22} />}
            </button>
          </header>
          <p>{skill.manifest.description}</p>
          <dl>
            <div><dt>{text.skillFieldSource}</dt><dd>{sourceLabel(skill, text)}</dd></div>
            <div><dt>{text.skillFieldIntegrity}</dt><dd title={skill.integrity}>{shortIntegrity(skill.integrity)}</dd></div>
            <div><dt>{text.skillFieldShell}</dt><dd>{skill.manifest.permissions.shell ? text.skillShellDeclared : text.skillBlocked}</dd></div>
            <div><dt>{text.skillFieldNetwork}</dt><dd>{skill.manifest.permissions.network.length === 0 ? text.skillBlocked : skill.manifest.permissions.network.join(', ')}</dd></div>
          </dl>
          {skill.manifest.slash !== null && <code className="skill-slash">/{skill.manifest.slash}</code>}
          {!skill.configured && <div className="skill-missing"><KeyRound size={13} /> {fill(text.skillMissingPrefix, { names: skill.missingEnv.join(', ') })}</div>}
          {skill.configured && <div className="skill-configured"><CheckCircle2 size={13} /> {text.skillConfigReady}</div>}
          <div className="skill-actions">
            {skill.manifest.requiredEnv.length > 0 && <button onClick={() => { setConfiguring(skill); setEnvironmentValues({}) }}><KeyRound size={13} /> {text.skillConfigure}</button>}
            <button disabled={!skill.enabled || !skill.configured || skill.manifest.command.length === 0 || busy} onClick={() => void run(skill)}><Play size={13} /> {text.skillRun}</button>
            <button data-active={skill.selectedForAgent} aria-pressed={skill.selectedForAgent} disabled={!skill.enabled || busy} onClick={() => void selectForAgent(skill, !skill.selectedForAgent)}>{skill.selectedForAgent ? <CheckCircle2 size={13} /> : <Bot size={13} />} {text.skillAgent}</button>
            {skill.source !== 'builtin' && <button className="danger" disabled={busy} onClick={() => void uninstall(skill)}><Trash2 size={13} /> {text.skillRemove}</button>}
          </div>
        </article>
      })}
    </div>
    <button className="browse-marketplace" onClick={() => setInstallOpen(true)}><Download size={15} /> {text.skillBrowse}</button>

    {installOpen && <div className="modal-backdrop" role="presentation">
      <section className="provider-dialog skill-dialog" role="dialog" aria-modal="true" aria-labelledby="skill-install-title" ref={installRef} tabIndex={-1}>
        <header><div><small>{text.skillInstallEyebrow}</small><h2 id="skill-install-title">{text.skillInstallTitle}</h2></div><button onClick={() => setInstallOpen(false)} aria-label={text.skillCloseDialog}><X size={16} /></button></header>
        <div className="skill-dialog-body">
          <div className="skill-install-kinds">
            <button data-active={installKind === 'folder'} onClick={() => setInstallKind('folder')}><FolderOpen size={15} /> {text.skillKindFolder}</button>
            <button data-active={installKind === 'zip'} onClick={() => setInstallKind('zip')}><Download size={15} /> {text.skillKindZip}</button>
            <button data-active={installKind === 'github'} onClick={() => setInstallKind('github')}><GitBranch size={15} /> GitHub</button>
          </div>
          <label><span>{installKind === 'github' ? text.skillLabelRepoUrl : installKind === 'zip' ? text.skillLabelZipPath : text.skillLabelFolderPath}</span><input value={installReference} onChange={(event) => setInstallReference(event.target.value)} placeholder={installKind === 'github' ? 'https://github.com/owner/repository' : 'C:\\path\\to\\skill'} /></label>
          <p>{text.skillInstallNote}</p>
          <button className="primary-button" disabled={busyId === 'install'} onClick={() => void install()}>{busyId === 'install' ? <LoaderCircle size={14} className="spin" /> : <Upload size={14} />} {text.skillValidateInstall}</button>
        </div>
      </section>
    </div>}

    {configuring !== null && <div className="modal-backdrop" role="presentation">
      <section className="provider-dialog skill-dialog" role="dialog" aria-modal="true" aria-labelledby="skill-config-title" ref={configureRef} tabIndex={-1}>
        <header><div><small>{text.skillConfigEyebrow}</small><h2 id="skill-config-title">{fill(text.skillConfigureTitle, { title: configuring.manifest.title })}</h2></div><button onClick={() => setConfiguring(null)} aria-label={text.skillCloseDialog}><X size={16} /></button></header>
        <div className="skill-dialog-body">
          {configuring.manifest.requiredEnv.map((requirement) => <label key={requirement.name}><span>{requirement.name}{requirement.optional ? ` · ${text.skillOptional}` : ''}</span><small>{requirement.description}</small><input type="password" autoComplete="off" value={environmentValues[requirement.name] ?? ''} onChange={(event) => setEnvironmentValues((current) => ({ ...current, [requirement.name]: event.target.value }))} placeholder={configuring.missingEnv.includes(requirement.name) ? text.skillRequired : text.skillKeepCurrent} /></label>)}
          <p>{text.skillConfigNote}</p>
          <button className="primary-button" disabled={busyId === configuring.id} onClick={() => void saveEnvironment()}><KeyRound size={14} /> {text.skillSaveSecurely}</button>
        </div>
      </section>
    </div>}

    {runOutput !== null && <div className="modal-backdrop" role="presentation">
      <section className="provider-dialog skill-dialog" role="dialog" aria-modal="true" aria-labelledby="skill-output-title" ref={outputRef} tabIndex={-1}>
        <header><div><small>{text.skillOutputEyebrow}</small><h2 id="skill-output-title">{text.skillOutputTitle}</h2></div><button onClick={() => setRunOutput(null)} aria-label={text.skillCloseDialog}><X size={16} /></button></header>
        <div className="skill-dialog-body"><pre className="skill-output">{runOutput}</pre></div>
      </section>
    </div>}
  </>
}
