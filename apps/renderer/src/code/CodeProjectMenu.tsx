/**
 * Session K — contextual project actions for the active workspace.
 *
 * Every row is derived from the real adaptive profile and calls the existing
 * Build/Test/Debug/Android/Designer services. A missing task is reported; no row
 * pretends an operation ran.
 */

import { Bug, FlaskConical, Hammer, LayoutTemplate, Play, Smartphone, Wrench } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { CodeTask } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { useDebugStore } from './debug-store'
import { launchDesktop } from './desktop-launch'
import { workspaceFamily } from './WorkspaceTools'
import { focusedEditorPath } from './run-editor-file'

const RUNNABLE_FILE = /\.(?:js|mjs|cjs|ts|mts|cts|py|java|rb|php|go|sh)$/iu
const RUN_TASK_IDS = ['npm:start', 'npm:dev', 'dotnet:run', 'csc:run'] as const

type LocalizedText = Record<keyof typeof en, string>

export function CodeProjectMenu({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const profile = useCodeStore((state) => state.profile)
  const activeTab = useCodeStore(focusedEditorPath)
  const setBottomTab = useCodeStore((state) => state.setBottomTab)
  const setSidebarTab = useCodeStore((state) => state.setSidebarTab)
  const requestTasksRefresh = useCodeStore((state) => state.requestTasksRefresh)
  const launchDebug = useDebugStore((state) => state.startOrContinue)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tasks, setTasks] = useState<readonly CodeTask[]>([])
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    void window.desktopApi.codetasks.getState().then((result) => {
      if (result.ok) setTasks(result.data.tasks)
    })
  }, [open])

  const primaryTask = RUN_TASK_IDS
    .map((id) => tasks.find((task) => task.id === id && task.shell !== true))
    .find((task) => task !== undefined)

  const run = async (): Promise<void> => {
    const family = workspaceFamily(profile?.primaryKind)
    if (family !== 'general') {
      setOpen(false)
      if (family === 'desktop') await launchDesktop('run', activeTab)
      else setSidebarTab('android')
      return
    }
    setBusy(true)
    setError(null)
    setBottomTab('tasks')
    try {
      if (activeTab !== null && RUNNABLE_FILE.test(activeTab)) {
        useCodeStore.getState().requestRunFile()
        setOpen(false)
        return
      }
      if (primaryTask !== undefined) {
        const result = await window.desktopApi.codetasks.run({ taskId: primaryTask.id })
        if (!result.ok) setError(`${result.error.code}: ${result.error.message}`)
        else requestTasksRefresh()
        return
      }
      setError(text.codeProjectRunUnavailable)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const debug = async (): Promise<void> => {
    setSidebarTab('debug')
    await launchDebug(activeTab)
  }

  if (profile === null) return null
  const build = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    setBottomTab('build')
    try {
      const result = await window.desktopApi.build.start({ configuration: 'debug' })
      if (!result.ok) setError(`${result.error.code}: ${result.error.message}`)
      else setOpen(false)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }
  const tests = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    setBottomTab('tests')
    try {
      const suites = await window.desktopApi.codetests.suites()
      if (!suites.ok) {
        setError(`${suites.error.code}: ${suites.error.message}`)
        return
      }
      const runnable = suites.data.suites.filter((suite) => suite.taskId !== null).map((suite) => suite.id)
      if (runnable.length === 0) {
        setError('No test suite has a configured runner task.')
        return
      }
      const result = await window.desktopApi.tests.start({ suiteIds: runnable })
      if (!result.ok) setError(`${result.error.code}: ${result.error.message}`)
      else setOpen(false)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="code-project-menu-root" ref={rootRef}>
      <button
        type="button"
        className="code-text-button code-project-menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setError(null)
          setOpen((value) => !value)
        }}
      >
        <Wrench size={13} />
        <span>{text.codeProjectActions}</span>
      </button>
      {open && (
        <div className="code-project-menu" role="menu" aria-label={text.codeProjectActions}>
          <button type="button" role="menuitem" disabled={busy} onClick={() => void run()}>
            <Play size={13} /> {text.codeTaskRun}
            {workspaceFamily(profile.primaryKind) !== 'general' ? '' : activeTab !== null && RUNNABLE_FILE.test(activeTab)
              ? ` · ${activeTab}`
              : primaryTask === undefined
                ? ''
                : ` · ${primaryTask.label}`}
          </button>
          {profile.capabilities.build && (
            <button type="button" role="menuitem" disabled={busy} onClick={() => void build()}>
              <Hammer size={13} /> {text.codeBuild}
            </button>
          )}
          {profile.capabilities.test && (
            <button type="button" role="menuitem" disabled={busy} onClick={() => void tests()}>
              <FlaskConical size={13} /> {text.codeTests}
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => { setOpen(false); void debug() }}>
            <Bug size={13} /> {text.codeDebug}
          </button>
          {profile.hasAndroid && (
            <button type="button" role="menuitem" onClick={() => { setSidebarTab('android'); setOpen(false) }}>
              <Smartphone size={13} /> {text.codeAndroid}
            </button>
          )}
          {profile.hasWeb && (
            <button type="button" role="menuitem" onClick={() => { setSidebarTab('designer'); setOpen(false) }}>
              <LayoutTemplate size={13} /> {text.codeDesigner}
            </button>
          )}
          {error !== null && <p className="code-project-menu-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  )
}
