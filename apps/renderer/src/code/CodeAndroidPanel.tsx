import { androidTestClassSchema } from '@openassist/shared-contracts'
import { copyText } from '../copy-text'
import { NativeSelect } from "../primitives/Select"
/**
 * CodeAndroidPanel — real Android toolchain, SDK, build and device control
 * (Master PRD AND-001..020).
 *
 * Nothing here is simulated: the readiness chips come from `probeAndroidToolchain`
 * (java/gradle/kotlinc/adb/emulator --version + SDK layout + AVD listing), the
 * project list is parsed statically from Gradle/AndroidManifest files, builds use
 * the existing managed runner after offline readiness checks, and device rows
 * come from `adb devices -l`. The SDK
 * installer is consent-gated by a server-side plan; the licence checkbox is a
 * second, explicit approval and SXCLAW still never accepts a licence for the user.
 *
 * Device and emulator controls report observed ADB/process state. Screenshots
 * are actual device captures; preview never invents a rendered application.
 */

import { LoaderCircle, Play, RefreshCw, Smartphone, Terminal, Wrench } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AndroidBuildData,
  AndroidDevice,
  AndroidDiagnostic,
  AndroidProjectSummary,
  AndroidSdkPackage,
  AndroidSdkPlanData,
  AndroidToolchainStatus,
  AndroidVirtualStatusData,
  FlutterProjectSummary,
  FlutterRunState,
  FlutterStatusData
} from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, presentOpError, type OpError } from '../errors/opError'
import { useCodeStore } from './code-store'
import { useDebugStore } from './debug-store'
import { toLaunchGroups } from './code-breakpoints'
import { PixelDiff } from './PixelDiff'
import { CodeDevicePreview } from './CodeDevicePreview'
import {
  ANDROID_SELECTION_EVENT, androidSelectionSchema, coalesceAndroidRefresh,
  createAndroidMetadataRefresh, createAndroidPanelScope, emptyAndroidSelection, loadAndroidSelection,
  reconcileAndroidSelection, saveAndroidSelection, selectedAndroidDevice,
  type AndroidSelection, type AndroidSelectionEvent, type AndroidSelectionStorage
} from './android-selection'
import {
  FLUTTER_SELECTION_EVENT, emptyFlutterSelection, flutterSelectionSchema, loadFlutterSelection,
  reconcileFlutterSelection, saveFlutterSelection,
  type FlutterSelection, type FlutterSelectionEvent
} from './flutter-selection'

type BuildReadiness = Extract<Awaited<ReturnType<typeof window.desktopApi.codeandroid.buildReadiness>>, { ok: true }>['data']
type BuildAction = 'assemble' | 'test' | 'clean' | 'rebuild' | 'repackage' | 'lint' | 'bundle' | 'compose-preview'

// Mount one pair at a time. A small compressed screenshot can still decode to
// tens of megabytes, especially with a matrix of phones, tablets and themes.
function ComposeGallery({ frames }: { frames: NonNullable<AndroidBuildData['previews']> }) {
  const [index, setIndex] = useState(0)
  const [natural, setNatural] = useState(false)
  const [difference, showDifference] = useState(false)
  const [overlay, setOverlay] = useState(false)
  const [split, setSplit] = useState(50)
  const [failed, setFailed] = useState(false)
  const [sizes, setSizes] = useState({ current:'', baseline:'' })
  const frame = frames[index]
  if (!frame) return null
  const same = !!sizes.current && sizes.current === sizes.baseline
  const compare = same && overlay
  const dimensions = (image: HTMLImageElement) => image.naturalWidth + ' × ' + image.naturalHeight
  return <figure>
    {frames.length > 1 && <div className="sx-preview-actions">
      <NativeSelect aria-label="Preview image" value={index} onChange={event => {
        setIndex(Number(event.target.value))
        showDifference(false); setOverlay(false)
        setFailed(false)
        setSizes({current:'',baseline:''})
      }}>{frames.map((item,i) => <option value={i} key={item.name}>{i + 1} / {frames.length} · {item.name}</option>)}</NativeSelect>
    </div>}
    <figcaption>{frame.name}</figcaption>
    <div className="sx-preview-actions">
      {frame.reference && <button type="button" className="code-text-button" aria-pressed={difference} disabled={!same}
        onClick={()=>showDifference(!difference)}>{difference?'Show images':'Pixel difference'}</button>}
      {!difference&&<button type="button" className="code-text-button" aria-pressed={natural} onClick={() => setNatural(!natural)}>{natural ? 'Fit width' : 'Actual size'}</button>}
      {!difference && frame.reference && <button type="button" className="code-text-button" disabled={!same} aria-pressed={compare}
        onClick={() => setOverlay(!overlay)}>{compare ? 'Stack images' : 'Compare images'}</button>}
    </div>
    {failed && <span role="alert">An image could not be decoded. Check the Gradle output.</span>}
    {sizes.current && sizes.baseline && !same && <span>Different image sizes. Overlay unavailable.</span>}
    {difference && same && frame.reference && <PixelDiff current={frame.png} baseline={frame.reference}/>}
    {!difference && compare && <label>Reference on left · {split}%
      <input type="range" aria-label="Reference coverage" min="0" max="100" value={split} onChange={event => setSplit(Number(event.target.value))}/>
    </label>}
    <div key={frame.name} style={difference&&same?{display:"none"}:undefined} className="sx-render-pair" data-natural={natural} data-overlay={compare}>
      <strong>{compare ? 'Reference / Rendered' : 'Rendered'} {sizes.current}</strong>
      <div>
        <img alt={'Rendered ' + frame.name} src={'data:image/png;base64,' + frame.png} onError={() => setFailed(true)}
          onLoad={event => { const current = dimensions(event.currentTarget); setSizes(prev => ({...prev, current})) }}/>
        {frame.reference && <>
          {!compare && <strong>Reference {sizes.baseline}</strong>}
          <img alt={'Reference ' + frame.name} src={'data:image/png;base64,' + frame.reference} onError={() => setFailed(true)}
            onLoad={event => { const baseline = dimensions(event.currentTarget); setSizes(prev => ({...prev, baseline})) }}
            style={compare ? {clipPath:'inset(0 ' + (100-split) + '% 0 0)'} : undefined}/>
          {compare && <i aria-hidden="true" style={{left:split+'%'}}/>}
        </>}
      </div>
    </div>
  </figure>
}
const selectionStorage = (): AndroidSelectionStorage | null => {
  try { return window.localStorage } catch { return null }
}

type LocalizedText = Record<keyof typeof en, string>

export type AndroidOp = 'status' | 'sdk' | 'plan' | 'install' | 'devices' | 'build' | 'apk' | 'launch' | 'logcat' | 'virtual' | 'avd' | 'emulator' | 'flutter'

const errorTitle = (op: AndroidOp, text: LocalizedText): string => {
  switch (op) {
    case 'status': return text.androidErrorStatus
    case 'sdk': return text.androidErrorSdk
    case 'plan': return text.androidErrorPlan
    case 'install': return text.androidErrorInstall
    case 'devices': return text.androidErrorDevices
    case 'build': return text.androidErrorBuild
    case 'apk': return text.androidErrorApk
    case 'launch': return text.androidErrorLaunch
    case 'logcat': return text.androidErrorLogcat
    case 'virtual': return text.androidErrorVirtual
    case 'avd': return text.androidErrorAvd
    case 'emulator': return text.androidErrorEmulator
    case 'flutter': return text.androidErrorFlutter
  }
}

const formatBytes = (bytes: number): string => bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

const statusChip = (label: string, detail: string | null, ready: boolean): React.JSX.Element => (
  <div className="code-android-chip" data-ready={ready} key={label}>
    <span className="code-android-chip-dot" aria-hidden="true" />
    <span className="code-android-chip-label">{label}</span>
    <span className="code-android-chip-detail">{detail ?? '—'}</span>
  </div>
)

const diagnosticRow = (entry: AndroidDiagnostic, index: number): React.JSX.Element => (
  <li key={`${entry.file ?? ''}:${entry.line ?? 0}:${index}`} className="code-android-diagnostic" data-severity={entry.severity}>
    <span className="code-android-diagnostic-source">{entry.source}</span>
    <span className="code-android-diagnostic-where">
      {entry.file === null ? '' : `${entry.file}${entry.line === null ? '' : `:${entry.line}`}${entry.column === null ? '' : `:${entry.column}`} — `}
    </span>
    <span>{entry.message}</span>
  </li>
)

export function AndroidVirtualStatusNotice({ checked, loading, error, text, onRefresh }: {
  checked: boolean
  loading: boolean
  error: OpError<'virtual'> | null
  text: LocalizedText
  onRefresh: () => void
}): React.JSX.Element {
  return <div>
    <p className="code-android-note" role="status" data-ready={false}>
      {loading || !checked ? text.androidLoading : 'Host and emulator readiness is blocked. Refresh to retry the check.'}
    </p>
    {error !== null && <ErrorAnatomy className="code-tree-error" error={presentOpError(error, () => text.androidErrorVirtual)} chrome={buildErrorChrome(text)} />}
    {checked && <button type="button" className="code-text-button" disabled={loading} onClick={onRefresh}>
      {loading ? <LoaderCircle size={14} className="code-spin" /> : <RefreshCw size={14} />}Refresh host/emulator status
    </button>}
  </div>
}

export function CodeAndroidPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const workspace = useCodeStore((state) => state.workspace?.path ?? null)
  const [workspaceRevision, setWorkspaceRevision] = useState(0)
  useEffect(() => useCodeStore.subscribe((next, previous) => {
    if (next.workspace?.path !== previous.workspace?.path) setWorkspaceRevision((value) => value + 1)
  }), [])
  return <AndroidWorkspacePanel key={JSON.stringify([workspace, workspaceRevision])} workspace={workspace} text={text} />
}

function AndroidWorkspacePanel({ text, workspace }: { text: LocalizedText; workspace: string | null }): React.JSX.Element {
  const [scope] = useState(() => createAndroidPanelScope(() => (useCodeStore.getState().workspace?.path ?? null) === workspace))
  useEffect(() => {
    scope.activate()
    // Invalidate synchronously at the store boundary too: an A→B→A switch can be
    // batched by React before the keyed child gets a chance to unmount.
    const unsubscribe = useCodeStore.subscribe((next, previous) => {
      if (next.workspace?.path === previous.workspace?.path) return
      scope.activate()
      artifactCurrent.current = null
      buildResultRef.current = null
      sourceStaleRef.current = true
      devicesRef.current = []
      setBuildResult(null)
      setLaunchPackage('')
      setTestClass('')
      setReadiness(null)
      setSourceStale(true)
      setDevices([])
      setLogcat('')
      setNotice(null)
    })
    return () => { unsubscribe(); scope.deactivate() }
  }, [scope])
  const [selection, setSelection] = useState(() => workspace === null ? emptyAndroidSelection() : loadAndroidSelection(selectionStorage(), workspace))
  const selectionRef = useRef(selection)
  const { project: projectPath, module: modulePath, variant, serial } = selection
  const busyRef = useRef(false)
  const virtualBusyRef = useRef(false)
  const flutterBusyRef = useRef(false)
  const readinessBusy = useRef(false)
  const readinessCurrent = useRef<(() => boolean) | null>(null)
  const [readiness, setReadiness] = useState<BuildReadiness | null>(null)
  const [readinessLoading, setReadinessLoading] = useState(false)
  const [sourceStale, setSourceStale] = useState(false)
  const [readinessRevision, setReadinessRevision] = useState(0)
  const [devicesLoading, setDevicesLoading] = useState(false)
  const [cancelPending, setCancelPending] = useState(false)
  const cancelPendingRef = useRef(false)
  const artifactCurrent = useRef<(() => boolean) | null>(null)
  const buildResultRef = useRef<AndroidBuildData | null>(null)
  const devicesLoadingRef = useRef(false)
  const devicesRef = useRef<readonly AndroidDevice[]>([])
  const [status, setStatus] = useState<AndroidToolchainStatus | null>(null)
  const [projects, setProjects] = useState<readonly AndroidProjectSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<OpError<AndroidOp> | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [buildResult, setBuildResult] = useState<AndroidBuildData | null>(null)

  const [devices, setDevices] = useState<readonly AndroidDevice[]>([])
  const [testClass, setTestClass] = useState('')
  const selectedTest = testClass.trim()
  const invalidTest = selectedTest !== '' && !androidTestClassSchema.safeParse(selectedTest).success
  const [launchPackage, setLaunchPackage] = useState('')
  const [logcat, setLogcat] = useState('')

  const [sdkPackages, setSdkPackages] = useState<readonly AndroidSdkPackage[] | null>(null)
  const [sdkFilter, setSdkFilter] = useState('')
  const [chosen, setChosen] = useState<readonly string[]>([])
  const [plan, setPlan] = useState<AndroidSdkPlanData | null>(null)
  const [approved, setApproved] = useState(false)
  const [acceptedLicenseIds, setAcceptedLicenseIds] = useState<string[]>([])
  const [installOutput, setInstallOutput] = useState('')

  const [virtual, setVirtual] = useState<AndroidVirtualStatusData | null>(null)
  const [virtualChecked, setVirtualChecked] = useState(false)
  const [virtualLoading, setVirtualLoading] = useState(false)
  const [virtualError, setVirtualError] = useState<OpError<'virtual'> | null>(null)
  const [virtualBusy, setVirtualBusy] = useState<string | null>(null)
  const [avdName, setAvdName] = useState('SXCLAW_Pixel')
  const [avdImage, setAvdImage] = useState('')
  const [avdProfile, setAvdProfile] = useState('')
  const [avdApproved, setAvdApproved] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [captureRequest, setCaptureRequest] = useState(0)

  const [flutter, setFlutter] = useState<FlutterStatusData | null>(null)
  const [flutterRun, setFlutterRun] = useState<FlutterRunState | null>(null)
  const [flutterProjects, setFlutterProjects] = useState<readonly FlutterProjectSummary[]>([])
  const [flutterSelection, setFlutterSelection] = useState(() => workspace === null ? emptyFlutterSelection() : loadFlutterSelection(selectionStorage(), workspace))
  const flutterSelectionRef = useRef(flutterSelection)
  const [flutterBusy, setFlutterBusy] = useState<string | null>(null)

  const errorChrome = useMemo(() => buildErrorChrome(text), [text])
  const sxError = useMemo(
    () => (error === null ? null : presentOpError(error, (op) => errorTitle(op, text))),
    [error, text]
  )

  const projectsRef = useRef<readonly AndroidProjectSummary[]>([])
  const sourceStaleRef = useRef(false)
  const invalidateBuild = useCallback((): void => {
    scope.invalidate('build')
    scope.invalidate('readiness')
    artifactCurrent.current = null
    buildResultRef.current = null
    setBuildResult(null)
    setLaunchPackage('')
    setTestClass('')
    setReadiness(null)
    setNotice(null)
  }, [scope])

  const updateSelection = useCallback((next: AndroidSelection): void => {
    if (!scope.current()) return
    const previous = selectionRef.current
    if (next.project !== previous.project || next.module !== previous.module || next.variant !== previous.variant) invalidateBuild()
    if (next.serial !== previous.serial) {
      scope.invalidate('device')
      setLogcat('')
    }
    selectionRef.current = next
    setSelection(next)
    if (workspace !== null) saveAndroidSelection(selectionStorage(), workspace, next)
  }, [scope, workspace, invalidateBuild])
  const setSerial = (next: string | null): void => updateSelection({ ...selectionRef.current, serial: next })

  const updateFlutterSelection = useCallback((next: FlutterSelection): void => {
    if (!scope.current()) return
    const parsed = flutterSelectionSchema.safeParse(next)
    if (!parsed.success) return
    flutterSelectionRef.current = parsed.data
    setFlutterSelection(parsed.data)
    if (workspace !== null) saveFlutterSelection(selectionStorage(), workspace, parsed.data)
  }, [scope, workspace])

  useEffect(() => {
    const changed = (event: Event): void => {
      const detail = (event as CustomEvent<FlutterSelectionEvent>).detail
      if (!scope.current() || detail?.workspace !== workspace) return
      const parsed = flutterSelectionSchema.safeParse(detail.selection)
      if (parsed.success) updateFlutterSelection(parsed.data)
    }
    window.addEventListener(FLUTTER_SELECTION_EVENT, changed)
    return () => window.removeEventListener(FLUTTER_SELECTION_EVENT, changed)
  }, [scope, updateFlutterSelection, workspace])

  const refresh = useMemo(() => createAndroidMetadataRefresh(scope, {
    probe: () => window.desktopApi.codeandroid.status(),
    start: () => {
      invalidateBuild()
      sourceStaleRef.current = true
      setSourceStale(true)
      setLoading(true)
      setError(null)
    },
    publish: (result, sourceUnchanged) => {
      if (result.ok) {
        // Show same-workspace metadata even if a tree notification arrived during
        // toolchain detection. Source freshness gates builds, not navigation.
        setStatus(result.data.environment)
        projectsRef.current = result.data.projects.slice(0, 20)
        setProjects(projectsRef.current)
        updateSelection(reconcileAndroidSelection(selectionRef.current, projectsRef.current))
        sourceStaleRef.current = !sourceUnchanged
        setSourceStale(!sourceUnchanged)
        if (sourceUnchanged) setReadinessRevision((value) => value + 1)
      } else setError(opError('status', result.error))
    },
    fail: (cause) => setError(opError('status', cause)),
    settled: () => { setLoading(false); setChecked(true) }
  }), [scope, invalidateBuild, updateSelection])

  const refreshVirtual = useMemo(() => coalesceAndroidRefresh(async () => {
    const current = scope.capture()
    setVirtualLoading(true)
    try {
      const result = await window.desktopApi.codeandroid.virtualStatus()
      if (!current()) return
      if (!result.ok) { setVirtual(null); setVirtualError(opError('virtual', result.error)); return }
      setVirtual(result.data)
      setVirtualError(null)
      const installed = result.data.images.find((image) => image.installed && image.compatible)
      setAvdImage((value) => value.length > 0 && result.data.images.some((image) => image.id === value) ? value : installed?.id ?? '')
      const pixel = result.data.profiles.find((profile) => profile.pixel) ?? result.data.profiles[0]
      setAvdProfile((value) => value.length > 0 && result.data.profiles.some((profile) => profile.id === value) ? value : pixel?.id ?? '')
    } catch (cause) {
      if (current()) { setVirtual(null); setVirtualError(opError('virtual', cause)) }
    } finally {
      if (current()) { setVirtualChecked(true); setVirtualLoading(false) }
    }
  }, scope.current), [scope])

  const refreshDevices = useMemo(() => coalesceAndroidRefresh(async () => {
    const current = scope.capture()
    // A previously online device is not an authority while its list is being revalidated.
    scope.invalidate('device')
    devicesLoadingRef.current = true
    setDevicesLoading(true)
    try {
      const result = await window.desktopApi.codeandroid.devices()
      if (!current()) return
      if (!result.ok) { devicesRef.current = []; setDevices([]); setError(opError('devices', result.error)); return }
      devicesRef.current = result.data.devices.slice(0, 100)
      setDevices(devicesRef.current)
      // Keep the chosen serial even if disconnected; NEVER select a replacement.
    } catch (cause) {
      if (current()) { devicesRef.current = []; setDevices([]); setError(opError('devices', cause)) }
    } finally {
      if (current()) { devicesLoadingRef.current = false; setDevicesLoading(false) }
    }
  }, scope.current), [scope])

  useEffect(() => {
    void refresh()
    void refreshVirtual()
    void refreshDevices()
  }, [refresh, refreshVirtual, refreshDevices])

  useEffect(() => window.desktopApi.codefs.onEvent((event) => {
    if (!scope.current() || event.type !== 'tree') return
    // Generated output is not a source/configuration change. All other filesystem
    // notifications invalidate immediately, but never trigger per-keystroke probes.
    if (event.gradleGeneratedOnly) return
    if (event.dir !== null && /(?:^|[\\/])(?:build|\.gradle|\.git|node_modules)(?:[\\/]|$)/u.test(event.dir)) return
    scope.invalidate('source')
    invalidateBuild()
    sourceStaleRef.current = true
    setSourceStale(true)
  }), [scope, invalidateBuild])

  const project = useMemo(() => projects.find((entry) => entry.path === projectPath) ?? null, [projects, projectPath])
  const module = useMemo(() => project?.modules.find((entry) => entry.path === modulePath) ?? null, [project, modulePath])
  const effectiveVariant = variant !== null && module?.variants.includes(variant) ? variant : null
  const onlineDevice = devicesLoading ? null : selectedAndroidDevice(devices, serial)
  const [comparison, setComparison] = useState('')
  const otherDevices = devices.filter(entry => entry.serial !== serial && entry.state === 'device')
  const comparisonDevice = onlineDevice && otherDevices.find(entry => entry.serial === comparison)
  useEffect(() => {
    if (!devicesLoading && !comparisonDevice && comparison) setComparison('')
  }, [comparisonDevice, comparison, devicesLoading])
  const deviceIsCurrent = (target: string): boolean => !devicesLoadingRef.current && selectionRef.current.serial === target && selectedAndroidDevice(devicesRef.current, target) !== null
  const deviceReason = devicesLoading ? 'Refreshing devices.' : serial === null ? 'Select an online device.'
    : onlineDevice === null ? `Selected device ${serial} is unavailable, offline or unauthorized. Select or reconnect it; no other device will be used.` : null

  const refreshReadiness = useMemo(() => coalesceAndroidRefresh(async () => {
    const selected = selectionRef.current
    const selectedProject = projectsRef.current.find((entry) => entry.path === selected.project)
    const selectedModule = selectedProject?.modules.find((entry) => entry.path === selected.module)
    if (sourceStaleRef.current || !selectedProject || !selectedModule || selected.variant === null || !selectedModule.variants.includes(selected.variant)) return
    const mounted = scope.capture()
    const current = scope.capture('readiness')
    readinessBusy.current = true
    setReadinessLoading(true)
    try {
      const request = { project: selectedProject.path, module: selectedModule.path, variant: selected.variant }
      let result = await window.desktopApi.codeandroid.buildReadiness(request)
      // A cold open can finish resolving tools during the first read-only check.
      // Retry only that check while the original workspace and selection are live.
      if (!result.ok && result.error.code === 'E-ANDROID-WORKSPACE' && current()) {
        await new Promise(resolve => setTimeout(resolve, 250))
        if (!current() || sourceStaleRef.current) return
        result = await window.desktopApi.codeandroid.buildReadiness(request)
      }
      if (!current()) return
      if (!result.ok) { readinessCurrent.current = null; setReadiness(null); setError(opError('build', result.error)); return }
      readinessCurrent.current = current
      setReadiness(result.data)
    } catch (cause) {
      if (current()) { readinessCurrent.current = null; setReadiness(null); setError(opError('build', cause)) }
    } finally {
      readinessBusy.current = false
      if (mounted()) setReadinessLoading(false)
    }
  }, scope.current), [scope])
  useEffect(() => {
    if (sourceStale) return
    const timer = window.setTimeout(() => void refreshReadiness(), 150)
    return () => window.clearTimeout(timer)
  }, [projectPath, modulePath, variant, readinessRevision, sourceStale, refreshReadiness])

  const buildReason = workspace === null ? 'Open an Android workspace.' : sourceStale ? 'Source or configuration changed. Refresh Android metadata before building.'
    : project === null || module === null ? 'Select an available project and module.'
    : effectiveVariant === null ? 'Select a supported static variant; evaluated variants are unresolved.'
    : readinessLoading ? 'Checking build prerequisites.' : readiness === null ? 'Build prerequisites have not been verified.'
    : !readiness.ready ? readiness.blockers.join(' ') || 'Build prerequisites are blocked.' : null

  const run = async (key: string, operation: AndroidOp, action: (current: () => boolean) => Promise<void>, lanes: string[] = []): Promise<void> => {
    if (busyRef.current || !scope.current()) return
    busyRef.current = true
    const mounted = scope.capture()
    const current = scope.capture(...lanes)
    setBusy(key)
    setError(null)
    try { await action(current) }
    catch (cause) { if (current()) setError(opError(operation, cause)) }
    finally { busyRef.current = false; if (mounted()) setBusy(null) }
  }

  const virtualRun = async (key: string, operation: AndroidOp, action: (current: () => boolean) => Promise<void>, lanes: string[] = []): Promise<void> => {
    if (virtualBusyRef.current || !scope.current()) return
    virtualBusyRef.current = true
    const mounted = scope.capture()
    const current = scope.capture(...lanes)
    setVirtualBusy(key)
    setError(null)
    try { await action(current) }
    catch (cause) { if (current()) setError(opError(operation, cause)) }
    finally { virtualBusyRef.current = false; if (mounted()) setVirtualBusy(null) }
  }

  const createAvd = (): Promise<void> => virtualRun('create', 'avd', async (current) => {
    const result = await window.desktopApi.codeandroid.createAvd({
      name: avdName.trim(),
      imageId: avdImage,
      deviceId: avdProfile,
      approved: true
    })
    if (!current()) return
    if (!result.ok) { setError(opError('avd', result.error)); return }
    setAvdApproved(false)
    setNotice(`${text.androidAvdCreated}: ${result.data.avd.name}`)
    await refreshVirtual()
  })

  // ── Google Pixel test phone: one-click setup ─────────────────────────────
  // The user's journey: press one button → the exact missing official packages
  // (cmdline-tools/platform-tools/emulator + a Google image) go through the SAME
  // reviewed plan + licence flow as every other SDK install, and the create form
  // comes back preloaded with the Pixel preset. Nothing here bypasses approval:
  // the plan still has to be reviewed and the licence explicitly accepted.
  const pixelPreference = useMemo(() => {
    if (virtual === null) return null
    const profile = virtual.profiles.find((row) => row.pixel) ?? null
    const installedImage =
      virtual.images.find((image) => image.installed && image.compatible && image.kind === 'google_apis_playstore') ??
      virtual.images.find((image) => image.installed && image.compatible && image.kind === 'google_apis') ??
      virtual.images.find((image) => image.installed && image.compatible) ?? null
    const downloadableImage =
      virtual.images.find((image) => !image.installed && image.compatible && image.kind === 'google_apis_playstore') ??
      virtual.images.find((image) => !image.installed && image.compatible && image.kind === 'google_apis') ?? null
    return { profile, installedImage, downloadableImage }
  }, [virtual])

  const pixelPackages = useMemo(() => {
    if (virtual === null || pixelPreference === null) return []
    const missing: string[] = []
    if (!virtual.tools.avdmanager) missing.push('cmdline-tools;latest')
    if (!virtual.tools.adb) missing.push('platform-tools')
    if (!virtual.tools.emulator) missing.push('emulator')
    if (pixelPreference.installedImage === null && pixelPreference.downloadableImage !== null) {
      missing.push(pixelPreference.downloadableImage.id)
    }
    return missing
  }, [virtual, pixelPreference])

  const applyPixelPreset = (): boolean => {
    if (pixelPreference === null) return false
    if (pixelPreference.profile !== null) {
      setAvdProfile(pixelPreference.profile.id)
      setAvdName('SXCLAW_Pixel')
    }
    const image = pixelPreference.installedImage ?? pixelPreference.downloadableImage
    if (image !== null) setAvdImage(image.id)
    return pixelPreference.profile !== null
  }
  // ──────────────────────────────────────────────────────────────────────────

  const deleteAvd = (name: string): Promise<void> => virtualRun(`delete:${name}`, 'avd', async (current) => {
    const result = await window.desktopApi.codeandroid.deleteAvd({ name, confirmed: true })
    if (!current()) return
    if (!result.ok) { setError(opError('avd', result.error)); return }
    setPendingDelete(null)
    setNotice(result.data.removed ? `${text.androidAvdDeleted}: ${result.data.name}` : text.androidAvdNotRemoved)
    await refreshVirtual()
  })

  const emulatorAction = (key: string, avd: string, action: 'start' | 'stop' | 'restart', embedded=false): Promise<void> => virtualRun(`${key}:${avd}`, 'emulator', async (current) => {
    const result = action === 'start'
      ? await window.desktopApi.codeandroid.startEmulator({ avd, ...(embedded ? {embedded:true} : {}) })
      : action === 'stop'
        ? await window.desktopApi.codeandroid.stopEmulator({ avd })
        : await window.desktopApi.codeandroid.restartEmulator({ avd })
    if (!current()) return
    if (!result.ok) { setError(opError('emulator', result.error)); return }
    if (action === 'stop') setNotice(text.androidEmulatorStopped)
    else setNotice(text.androidEmulatorStarting)
    await refreshVirtual()
  })

  const captureScreenshot = (targetSerial: string): void => {
    if (!deviceIsCurrent(targetSerial)) return
    setCaptureRequest(value => value + 1)
  }

  const flutterAction = async (key: string, action: (current: () => boolean) => Promise<void>, lanes: string[] = []): Promise<void> => {
    if (flutterBusyRef.current || !scope.current()) return
    flutterBusyRef.current = true
    const mounted = scope.capture()
    const current = scope.capture(...lanes)
    setFlutterBusy(key)
    setError(null)
    try { await action(current) }
    catch (cause) { if (current()) setError(opError('flutter', cause)) }
    finally { flutterBusyRef.current = false; if (mounted()) setFlutterBusy(null) }
  }
  const loadFlutter = (): Promise<void> => flutterAction('status', async (current) => {
    const [status, modelsResult, stateResult] = await Promise.all([
      window.desktopApi.codeandroid.flutterStatus(),
      window.desktopApi.env.developmentModels(),
      window.desktopApi.codeandroid.flutterState()
    ])
    if (!current()) return
    if (!status.ok) { setError(opError('flutter', status.error)); return }
    setFlutter(status.data)
    if (stateResult.ok) setFlutterRun(stateResult.data)
    else setError(opError('flutter', stateResult.error))
    if (!modelsResult.ok) {
      setError(opError('flutter', modelsResult.error))
      return
    }
    const summaries = modelsResult.data.flatMap((model) => model.flutterProject === undefined ? [] : [model.flutterProject])
    setFlutterProjects(summaries)
    updateFlutterSelection(reconcileFlutterSelection(flutterSelectionRef.current, summaries))
  })

  const selectedFlutterProject = flutterProjects.find((project) => project.path === flutterSelection.project) ?? null
  const selectedFlutterDevice = flutter?.devices.find((device) => device.id === flutterSelection.deviceId) ?? null
  const selectedAdbDevice = devices.find((device) => device.serial === flutterSelection.deviceId) ?? null
  const flutterTarget = flutterSelection.target ?? selectedFlutterProject?.entryCandidates[0] ?? null
  const flutterTargetValid = flutterTarget !== null && (selectedFlutterProject?.entryCandidates.includes(flutterTarget) ?? false)
  const flutterRunReady = selectedFlutterProject?.kind === 'flutter-application' && flutterTargetValid && selectedFlutterDevice !== null
    && selectedFlutterDevice.supported && selectedFlutterProject.packageConfig.present && selectedFlutterProject.packageConfig.parsed
    && selectedFlutterProject.packageConfig.missingPackages.length === 0
    && selectedFlutterProject.packageConfig.unavailableRoots === 0
    && (!selectedFlutterDevice.targetPlatform?.startsWith('android') || selectedAdbDevice?.state === 'device')
  const setFlutterDevice = (deviceId: string | null): void => {
    updateFlutterSelection({ ...flutterSelectionRef.current, deviceId })
    if (devices.some(device => device.serial === deviceId && device.state === 'device')) setSerial(deviceId)
  }
  const setFlutterTarget = (target: string | null): void => updateFlutterSelection({ ...flutterSelectionRef.current, target })
  const runFlutter = (): Promise<void> => flutterAction('run', async (current) => {
    const project = flutterSelectionRef.current.project
    const target = flutterSelectionRef.current.target
    const deviceId = flutterSelectionRef.current.deviceId
    if (project === null || target === null || deviceId === null || !flutterRunReady) return
    const result = await window.desktopApi.codeandroid.flutterRun({ project, target, deviceId })
    if (!current()) return
    if (!result.ok) { setError(opError('flutter', result.error)); return }
    setFlutterRun(result.data)
    setNotice(text.flutterRunStarted)
  }, ['device'])

  const flutterCommand = (command: 'hot-reload' | 'hot-restart' | 'stop'): Promise<void> => flutterAction(command, async (current) => {
    const result = await window.desktopApi.codeandroid.flutterCommand({ command })
    if (!current()) return
    if (!result.ok) { setError(opError('flutter', result.error)); return }
    if (command === 'stop') setNotice(text.flutterStopped)
    else setNotice(result.data.code === 0 ? (command === 'hot-reload' ? text.flutterReloaded : text.flutterRestarted) : `${text.flutterCommandFailed}: ${result.data.message}`)
  })

  // Emulator/Flutter events are pushed by main; they never invent state here.
  useEffect(() => {
    const current = scope.capture()
    const offEmulator = window.desktopApi.codeandroid.onEmulatorEvent((record) => {
      if (!current()) return
      setVirtual((current) => {
        if (current === null) return current
        const others = current.emulators.filter((entry) => entry.avd !== record.avd)
        const next = [...others, record].filter((entry) => entry.phase !== 'stopped').sort((left, right) => left.avd.localeCompare(right.avd))
        return { ...current, emulators: next }
      })
      if (record.embedded && record.phase === 'running') {
        setSerial(record.serial)
        setNotice('Virtual phone ready. Open the phone controls below Devices.')
      }
      if (record.phase === 'running' || record.phase === 'stopped' || record.phase === 'failed' || record.phase === 'crashed') {
        void refreshDevices()
        if (record.phase !== 'running') void refreshVirtual()
      }
    })
    const offFlutter = window.desktopApi.codeandroid.onFlutterEvent((state) => { if (current()) setFlutterRun(state) })
    return () => {
      offEmulator()
      offFlutter()
    }
  }, [scope, refreshDevices, refreshVirtual])

  const loadSdk = (): Promise<void> => run('sdk', 'sdk', async (current) => {
    const result = await window.desktopApi.codeandroid.sdkList()
    if (!current()) return
    if (!result.ok) { setError(opError('sdk', result.error)); return }
    setSdkPackages(result.data.packages)
    setPlan(null)
    setApproved(false)
    setAcceptedLicenseIds([])
    setChosen([])
  })

  const installPlanRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (plan) installPlanRef.current?.scrollIntoView({block:'nearest'})
  }, [plan])
  const planInstall = (packages?: readonly string[]): Promise<void> => run('plan', 'plan', async (current) => {
    const list = packages ?? chosen
    if (list.length === 0) return
    const result = await window.desktopApi.codeandroid.sdkPlan({ packages: [...list] })
    if (!current()) return
    if (!result.ok) { setError(opError('plan', result.error)); return }
    setPlan(result.data)
    setApproved(false)
    setAcceptedLicenseIds([])
  })

  const setupPixelPhone = async (): Promise<void> => {
    if (virtual === null) return
    if (applyPixelPreset()) setNotice(text.androidPixelPresetApplied)
    if (pixelPackages.length > 0) await planInstall(pixelPackages)
  }

  // While the install runs, poll the live sdkmanager output tail (bounded, real
  // process output) so the user sees download/extract progress as it happens.
  useEffect(() => {
    if (busy !== 'install') return
    let alive = true
    const tick = (): void => {
      void window.desktopApi.codeandroid.sdkInstallState().then((result) => {
        if (!alive || !result.ok || result.data === null) return
        const tail = result.data.tail.trim()
        if (tail.length > 0) setInstallOutput(tail.slice(-6_000))
      }).catch(() => undefined)
    }
    tick()
    const timer = window.setInterval(tick, 700)
    return () => { alive = false; window.clearInterval(timer) }
  }, [busy])

  /** One-click download of a compatible (not-installed) Google system image:
   *  its sdkmanager package id is planned through the SAME reviewed install flow. */
  const downloadImage = (imageId: string): Promise<void> => planInstall([imageId])

  const installPlan = (): Promise<void> => run('install', 'install', async (current) => {
    if (plan === null || !approved) return
    setInstallOutput('')
    const result = await window.desktopApi.codeandroid.sdkInstall({ planId: plan.planId, approved: true, acceptedLicenseIds })
    if (!current()) return
    if (!result.ok) {
      // A user-initiated cancel is not a failure; the service reports it as a
      // typed cancellation while the child is killed, so surface it as a notice.
      if (result.error.code === 'E-ANDROID-SDK-CANCELLED') {
        setNotice(text.androidInstallCancelled)
        setPlan(null)
        setApproved(false)
    setAcceptedLicenseIds([])
        return
      }
      setError(opError('install', result.error))
      return
    }
    setInstallOutput(result.data.output)
    setNotice(`${text.androidInstalled}: ${result.data.installed.join(', ')}`)
    setPlan(null)
    setApproved(false)
    setAcceptedLicenseIds([])
    setChosen([])
    await refresh()
    if (current()) await refreshVirtual()
  })

  // Cancellation is deliberately separate from `run`: the install promise is
  // still in flight, and both settle in their own time. The service refuses a
  // cancel for anything that is not running, so a stale click cannot abort work.
  const cancelInstall = async (): Promise<void> => {
    if (plan === null || !scope.current()) return
    const current = scope.capture()
    setError(null)
    try {
      const result = await window.desktopApi.codeandroid.sdkCancel({ planId: plan.planId })
      if (!current()) return
      if (!result.ok) {
        setError(opError('install', result.error))
        return
      }
      setNotice(result.data.cancelled ? text.androidInstallCancelled : text.androidNothingInstalling)
    } catch (cause) {
      if (current()) setError(opError('install', cause))
    }
  }

  const buildNow = (action: BuildAction, allowNetwork = false): Promise<void> => {
    if (!scope.current() || buildReason !== null || readinessCurrent.current?.() !== true || busyRef.current || cancelPendingRef.current || readinessBusy.current || sourceStaleRef.current) return Promise.resolve()
    // Advance before capturing this build's revision, so no older APK/package survives.
    scope.invalidate('build')
    artifactCurrent.current = null
    buildResultRef.current = null
    setBuildResult(null)
    setLaunchPackage('')
    return run(`build:${action}`, 'build', async (current) => {
      const selected = selectionRef.current
      if (project === null || module === null || effectiveVariant === null || selected.project !== project.path || selected.module !== module.path || selected.variant !== effectiveVariant) return
      const result = await window.desktopApi.codeandroid.build({ project: project.path, module: module.path, variant: effectiveVariant, action, ...(allowNetwork ? { allowNetwork: true } : {}) })
      if (!current()) return
      if (!result.ok) { setError(opError('build', result.error)); return }
      const succeeded = result.data.exitCode === 0 && (result.data.state === undefined || result.data.state === 'passed')
      const artifactAction = action === 'assemble' || action === 'rebuild' || action === 'repackage'
      const next = { ...result.data, apk: succeeded && artifactAction ? result.data.apk : null }
      artifactCurrent.current = current
      buildResultRef.current = next
      setBuildResult(next)
      setNotice(result.data.state === 'stopped' ? 'Build stopped.' : succeeded ? text.androidBuildSucceeded : text.androidBuildFailed)
      if (succeeded && artifactAction && module.type === 'application') setLaunchPackage(result.data.apk?.packageName ?? '')
    }, ['build'])
  }

  const cancelBuild = async (): Promise<void> => {
    if (!busy?.startsWith('build:') || cancelPendingRef.current || !scope.current()) return
    const current = scope.capture()
    cancelPendingRef.current = true
    setCancelPending(true)
    try {
      const result = await window.desktopApi.codeandroid.cancelBuild()
      if (!current()) return
      if (!result.ok) { setError(opError('build', result.error)); return }
      setNotice(result.data.cancelled ? 'Build cancellation requested.' : 'No Android build is running.')
    } catch (cause) { if (current()) setError(opError('build', cause)) }
    finally { cancelPendingRef.current = false; if (current()) setCancelPending(false) }
  }

  const installApk = (): Promise<void> => run('apk', 'apk', async (current) => {
    if (sourceStaleRef.current || artifactCurrent.current?.() !== true || buildResultRef.current !== buildResult || buildResult?.apk == null || buildResult.exitCode !== 0 || module?.type !== 'application' || onlineDevice === null || !deviceIsCurrent(onlineDevice.serial)) return
    const result = await window.desktopApi.codeandroid.installApk({ serial: onlineDevice.serial, apk: buildResult.apk.path })
    if (!current()) return
    if (!result.ok) { setError(opError('apk', result.error)); return }
    setNotice(result.data.output.trim())
  }, ['build', 'device'])

  const debugApp = (): Promise<void> => run('launch', 'launch', async current => {
    if (!project || !module || !onlineDevice || !launchPackage || !deviceIsCurrent(onlineDevice.serial)) return
    const result = await window.desktopApi.codeandroid.debug({ project: project.path, module: module.path, serial: onlineDevice.serial, packageName: launchPackage, breakpoints: toLaunchGroups(useDebugStore.getState().breakpoints) })
    if (!current()) return
    if (!result.ok) { setError(opError('launch', result.error)); return }
    await useDebugStore.getState().refresh()
    if (current()) useCodeStore.getState().setSidebarTab('debug')
  })

  const launchApp = (diagnostic?: 'performance' | 'instrumentation'): Promise<void> => run(diagnostic ?? 'launch', 'launch', async (current) => {
    if (sourceStaleRef.current || artifactCurrent.current?.() !== true || buildResultRef.current !== buildResult || onlineDevice === null || !deviceIsCurrent(onlineDevice.serial) || module?.type !== 'application' || buildResult?.apk == null || launchPackage.length === 0 || launchPackage !== buildResult.apk.packageName) return
    if (diagnostic === 'instrumentation' && invalidTest) return
    const result = await window.desktopApi.codeandroid.launch({ ...(diagnostic ? { diagnostic } : {}),
      ...(diagnostic === 'instrumentation' && selectedTest ? { testClass: selectedTest } : {}), serial: onlineDevice.serial, packageName: launchPackage, activity: module.launcherActivity })
    if (!current()) return
    if (!result.ok) { setError(opError('launch', result.error)); return }
    setNotice(result.data.output.trim())
  }, ['build', 'device'])

  const readLogcat = (): Promise<void> => run('logcat', 'logcat', async (current) => {
    if (onlineDevice === null || !deviceIsCurrent(onlineDevice.serial)) return
    const result = await window.desktopApi.codeandroid.logcat({ serial: onlineDevice.serial, lines: 400 })
    if (!current()) return
    if (!result.ok) { setError(opError('logcat', result.error)); return }
    setLogcat(result.data.output)
  }, ['device'])

  const filteredPackages = useMemo(() => {
    if (sdkPackages === null) return []
    const needle = sdkFilter.trim().toLowerCase()
    const rows = needle.length === 0 ? sdkPackages : sdkPackages.filter((entry) =>
      entry.path.toLowerCase().includes(needle) || (entry.description ?? '').toLowerCase().includes(needle))
    return rows.slice(0, 200)
  }, [sdkPackages, sdkFilter])

  const togglePackage = (path: string): void => {
    setChosen((current) => current.includes(path)
      ? current.filter((entry) => entry !== path)
      : current.length >= 10 ? current : [...current, path])
  }

  return (
    <div className="code-android">
      <div className="code-sidebar-header">
        <span className="code-sidebar-title">{text.codeAndroid}</span>
        <div className="code-sidebar-header-actions">
        <button
          type="button"
          className="code-icon-button"
          title={text.androidRefresh}
          aria-label={text.androidRefresh}
          onClick={() => void refresh()}
          disabled={loading}
        >
          {loading ? <LoaderCircle size={15} className="code-spin" /> : <RefreshCw size={15} />}
        </button>
      </div>
      </div>

      {sxError !== null && <ErrorAnatomy className="code-tree-error" error={sxError} chrome={errorChrome} />}
      {notice !== null && notice.length > 0 && <p className="code-android-notice" role="status">{notice}</p>}

      {!checked && loading && <p className="code-android-empty">{text.androidLoading}</p>}
      {checked && status === null && sxError === null && (
        <div className="code-android-empty">
          <p>{text.androidUnavailable}</p>
          <button type="button" className="code-text-button" onClick={() => void refresh()}>{text.androidRetry}</button>
        </div>
      )}

      {status !== null && (
        <section className="code-android-section" aria-label={text.androidEnvironment}>
          <h3 className="code-android-heading">{text.androidEnvironment}</h3>
          <div className="code-android-chips">
            {statusChip(text.androidJdk, status.jdk.version, status.ready.jdk)}
            {statusChip(text.androidSdk, status.sdk === null ? null : `${status.sdk.platforms.join(', ') || text.androidNone}`, status.ready.sdk)}
            {statusChip(text.androidGradle, status.gradle.version, status.ready.gradle)}
            {statusChip(text.androidKotlin, status.kotlin.version, status.kotlin.path !== null)}
            {statusChip(text.androidAdb, status.adb.version, status.ready.adb)}
          </div>
          {status.sdk !== null && (
            <dl className="code-android-facts">
              <dt>{text.androidSdkRoot}</dt><dd>{status.sdk.root}</dd>
              <dt>{text.androidBuildTools}</dt><dd>{status.sdk.buildTools.join(', ') || text.androidNone}</dd>
              <dt>{text.androidSystemImages}</dt>
              <dd>{status.sdk.systemImages.length === 0 ? text.androidNone : status.sdk.systemImages.map((image) => `${image.api}/${image.tag}/${image.abi}`).join(', ')}</dd>
              <dt>{text.androidAvds}</dt><dd>{status.emulator.avds.join(', ') || text.androidNone}</dd>
            </dl>
          )}
          {status.missing.length > 0 && (
            <ul className="code-android-missing">
              {status.missing.map((row) => <li key={row}>{row}</li>)}
            </ul>
          )}
          <p className="code-android-note" data-ready={status.ready.virtualDevice}>
            <Smartphone size={14} aria-hidden="true" />
            {status.ready.virtualDevice ? text.androidVirtualReady : text.androidVirtualPending}
          </p>
          <p className="code-android-note">{text.androidVirtualScope}</p>
        </section>
      )}

      <section className="code-android-section" aria-label={text.androidProjects}>
        <h3 className="code-android-heading">{text.androidProjects}</h3>
        {projects.length === 0 ? (
          <p className="code-android-note">{text.androidNoProjects}</p>
        ) : (
          <>
            <label className="code-android-field">
              <span>{text.androidProject}</span>
              <NativeSelect value={projectPath ?? ''} onChange={(event) => updateSelection(reconcileAndroidSelection({ ...selectionRef.current, project: event.target.value, module: null, variant: null }, projects))}>
                {project === null && <option value={projectPath ?? ''}>{projectPath === null ? 'Select a project' : `Unavailable: ${projectPath || '.'}`}</option>}
                {projects.map((entry) => <option key={entry.path} value={entry.path}>{entry.name} ({entry.path || '.'})</option>)}
              </NativeSelect>
            </label>
            {project !== null && (
              <>
                <p className="code-android-note">
                  {project.wrapper.present || project.wrapper.version !== null
                    ? `${text.androidWrapper}: ${project.wrapper.version ?? text.androidWrapperDetected}`
                    : text.androidWrapperMissing}
                </p>
                <p className="code-android-note">{project.metadata === 'static' ? 'Static project metadata' : 'Project metadata'} · Gradle has not been evaluated for discovery.</p>
                {project.gradleFiles.length > 0 && <dl className="code-android-facts"><dt>Gradle configuration</dt><dd>{project.gradleFiles.join(', ')}</dd></dl>}
                {project.notes.map((note, index) => <p key={index} className="code-android-note">{note}</p>)}
                <label className="code-android-field">
                  <span>{text.androidModule}</span>
                  <NativeSelect value={modulePath ?? ''} onChange={(event) => updateSelection(reconcileAndroidSelection({ ...selectionRef.current, module: event.target.value, variant: null }, projects))}>
                    {module === null && <option value={modulePath ?? ''}>{modulePath === null ? 'Select a module' : `Unavailable: ${modulePath || '.'}`}</option>}
                    {project.modules.map((entry) => (
                      <option key={entry.id || entry.path} value={entry.path}>{entry.gradlePath} · {entry.type} — {entry.applicationId ?? entry.namespace ?? text.androidNoApplicationId}</option>
                    ))}
                  </NativeSelect>
                </label>
                {module !== null && <>
                  <dl className="code-android-facts">
                    <dt>Module</dt><dd>{module.gradlePath} · {module.type}</dd>
                    <dt>Namespace</dt><dd>{module.namespace ?? 'Unresolved'}</dd>
                    <dt>SDK min / target / compile</dt><dd>{module.minSdk ?? '?'} / {module.targetSdk ?? '?'} / {module.compileSdk ?? '?'}</dd>
                    <dt>Android Gradle Plugin</dt><dd>{module.agpVersion ?? 'Unresolved'}</dd>
                    <dt>Source sets</dt><dd>{module.sourceSets.map((entry) => `${entry.name} (${entry.kind})`).join(', ') || 'None discovered'}</dd>
                  </dl>
                  {module.variantState === 'unresolved' ? (
                    <p className="code-android-note">Variants: unresolved (Gradle evaluation required)
                      {module.variantCandidates.length > 0 && <span> · Candidates: {module.variantCandidates.join(', ')}</span>}
                    </p>
                  ) : <p className="code-android-note">{module.variants.length} declared targets · Gradle checks the selection at build time.</p>}
                  {module.notes.length > 0 && <details className="code-android-details">
                    <summary>Module details · {module.notes.length}</summary>
                    {module.notes.map((note, index) => <p key={index} className="code-android-note">{note}</p>)}
                  </details>}
                </>}
                <label className="code-android-field">
                  <span>{text.androidVariant}</span>
                  <NativeSelect value={variant ?? ''} onChange={(event) => updateSelection({ ...selectionRef.current, variant: event.target.value })} disabled={module === null || module.variants.length === 0}>
                    {effectiveVariant === null && <option value={variant ?? ''}>{variant === null ? 'No supported static variant' : `Unavailable: ${variant}`}</option>}
                    {(module?.variants ?? []).map((entry) => <option key={entry} value={entry}>{entry}</option>)}
                  </NativeSelect>
                </label>
                <p className="code-android-note" role="status" data-ready={buildReason === null}>{buildReason === null ? 'Build ready (validated prerequisites; execution remains offline).' : buildReason}</p>
                {readiness?.missingSdkPackages?.length && !sourceStale && !readinessLoading ? (
                  <div className="code-android-actions code-android-quickfix">
                    <button type="button" className="code-text-button code-android-primary"
                      disabled={busy !== null || cancelPending}
                      onClick={() => void planInstall(readiness.missingSdkPackages)}>
                      <Wrench size={14} aria-hidden="true" /> Review SDK repair
                    </button>
                    <span className="code-android-hint">{readiness.missingSdkPackages.join(' · ')}</span>
                  </div>
                ) : null}
                {readiness !== null && <>
                  <dl className="code-android-facts">
                    <dt>Gradle / AGP / JDK</dt><dd>{readiness.gradleVersion ?? '?'} / {readiness.agpVersion ?? '?'} / {readiness.jdkMajor ?? '?'}</dd>
                    <dt>Distribution</dt><dd>{readiness.distributionState}</dd>
                  </dl>
                  {readiness.blockers.length > 0 && <ul className="code-android-missing">{readiness.blockers.map((reason, index) => <li key={index}>{reason}</li>)}</ul>}
                  {readiness.notes.map((note, index) => <p className="code-android-note" key={index}>{note}</p>)}
                  {readiness.taskPreview !== null && <code className="code-android-command">{readiness.taskPreview}</code>}
                </>}
                <div className="code-android-actions">
                  {([['assemble', text.androidBuild], ['rebuild', 'Rebuild'], ['clean', 'Clean'], ['test', 'Test (local JVM)'], ['lint', 'Run lint']] as const).map(([action, label]) => (
                    <button key={action} type="button" className={`code-text-button${action === 'assemble' ? ' code-android-primary' : ''}`} onClick={() => void buildNow(action)} disabled={busy !== null || cancelPending || buildReason !== null} title={buildReason ?? (busy !== null || cancelPending ? 'Another Android operation is running.' : `${label} the selected module/variant using offline Gradle.`)}>
                      {busy === `build:${action}` ? <LoaderCircle size={14} className="code-spin" /> : action === 'assemble' ? <Wrench size={14} /> : null}{label}
                    </button>
                  ))}
                  {module?.type === 'application' && <button type="button" className="code-text-button" onClick={() => void buildNow('bundle')} disabled={busy !== null || cancelPending || buildReason !== null} title="Build an AAB using this variant’s Gradle signing configuration. Verify signing before publication.">Build App Bundle</button>}
                  <button type="button" className="code-text-button" onClick={() => void buildNow('assemble', true)} disabled={busy !== null || cancelPending || buildReason !== null} title="Review permission to resolve project dependencies online and build the selected variant.">Sync dependencies and build…</button>
                  {busy?.startsWith('build:') && <button type="button" className="code-text-button" onClick={() => void cancelBuild()} disabled={cancelPending}>{cancelPending ? 'Stopping…' : 'Stop build'}</button>}
                  <button type="button" className="code-text-button" onClick={() => useCodeStore.getState().setBottomTab('tasks')}>View live output → Tasks</button>
                </div>
                <details className="sx-compose-preview">
                  <summary>Compose preview</summary>
                  <p>Save your Kotlin files first. Render this variant’s @PreviewTest functions with Gradle and compare them with your saved screenshots. References stay unchanged.</p>
                  <div className="sx-preview-actions">
                    <button type="button" className="code-text-button" disabled={busy !== null || cancelPending || buildReason !== null}
                      title={buildReason ?? 'Run offline screenshot validation'} onClick={() => void buildNow('compose-preview')}>Render previews</button>
                    <button type="button" className="code-text-button" disabled={busy !== null || cancelPending || buildReason !== null}
                      onClick={() => void buildNow('compose-preview', true)}>Render with dependencies…</button>
                  </div>
                  {buildResult?.previews?.length === 0 && <p role="status">No new image. Check the Gradle output and the screenshotTest source set.</p>}
                  {buildResult?.previews?.length ? <ComposeGallery key={buildResult.taskRunId} frames={buildResult.previews}/> : null}
                </details>
                <p className="code-android-note">Local JVM tests do not deploy an app. Instrumented tests are blocked until a validated device-test workflow is available.</p>
                <p className="code-android-hint">{text.androidBuildHint}</p>
                {busy?.startsWith('build:') && <p className="code-android-note" role="status">Android {busy.slice(6)} request in progress. Tasks shows genuine process output; no progress percentage is inferred.</p>}
                {buildResult !== null && (
                  <div className="code-android-build">
                    <p className="code-android-note" data-ready={buildResult.exitCode === 0}>
                      {buildResult.commandPreview} → {buildResult.exitCode === null ? text.androidNoExitCode : `${text.androidExitCode} ${buildResult.exitCode}`}
                      {buildResult.state ? ` · ${buildResult.state}` : ''}{buildResult.durationMs == null ? '' : ` · ${(buildResult.durationMs / 1000).toFixed(1)} s`}
                    </p>
                    {buildResult.taskRunId && <p className="code-android-note">Task run: {buildResult.taskRunId}</p>}
                    {buildResult.diagnostics.length > 0 && <ul className="code-android-diagnostics">{buildResult.diagnostics.map(diagnosticRow)}</ul>}
                    {buildResult.bundle ? (
                      <section className="code-android-bundle" aria-label="Android App Bundle">
                        <strong>App Bundle · {formatBytes(buildResult.bundle.bytes)}</strong>
                        <code dir="ltr">{buildResult.bundle.path}</code>
                        <span>{buildResult.bundle.entries.toLocaleString()} entries · Signing unverified</span>
                        <details className="code-android-details">
                          <summary>SHA-256 checksum</summary>
                          <code dir="ltr">{buildResult.bundle.sha256}</code>
                        </details>
                        <div>
                          <button type="button" className="code-text-button" onClick={() => void copyText(buildResult.bundle!.path)
                            .then(() => setNotice('Project-relative bundle path copied.'), () => setNotice('Copy failed. Select the path above.'))}>Copy path</button>
                          <button type="button" className="code-text-button" onClick={() => void copyText(buildResult.bundle!.sha256)
                            .then(() => setNotice('Checksum copied.'), () => setNotice('Copy failed. Select the checksum above.'))}>Copy SHA-256</button>
                        </div>
                      </section>
                    ) : buildResult.commandPreview.includes(':bundle') ? (
                      <p className="code-android-note">{buildResult.state === 'passed'
                        ? 'No fresh bundle found. Clean and rebuild this variant, then check the build output.'
                        : 'No bundle produced. Check the build output.'}</p>
                    ) : buildResult.apk !== null ? (
                      <div className="code-android-apk">
                        <span>{text.androidApk}: {buildResult.apk.path} ({formatBytes(buildResult.apk.bytes)}{buildResult.apk.signature === 'verified-signed' ? ', Signed' : buildResult.apk.signature === 'verified-unsigned' ? ', Unsigned' : ', Signature not verified'})</span>
                        {buildResult.apk.contents && <details className="apk-breakdown">
                          <summary>APK contents · {buildResult.apk.contents.count.toLocaleString()} entries</summary>
                          <p>Compressed sizes exclude archive and signing overhead.</p>
                          {buildResult.apk.contents.sections.map(s => <div key={s.name}>
                            <span>{s.name}</span><progress aria-label={s.name} max={buildResult.apk!.bytes} value={s.bytes}/><strong>{formatBytes(s.bytes)}</strong>
                          </div>)}
                          <h4>Largest entries</h4>
                          {buildResult.apk.contents.largest.map((s, i) => <div key={i}><code dir="ltr">{s.name}</code><strong>{formatBytes(s.bytes)}</strong></div>)}
                        </details>}
                        <button type="button" className="code-text-button" onClick={() => void installApk()} disabled={busy !== null || onlineDevice === null || module?.type !== 'application' || sourceStale} title={deviceReason ?? (module?.type !== 'application' ? 'An application module APK is required.' : 'Install the current verified build artifact on the selected device.')}>
                          {text.androidInstallApk}
                        </button>
                      </div>
                    ) : module?.type === 'application' && buildResult.commandPreview.includes(':assemble') ? (
                      <div className="code-android-note">
                        {buildResult.state === 'passed' ? 'No fresh APK was verified. Repackage to keep compiled files, or use Rebuild for a clean build.' : 'Check the build output before retrying.'}
                        {buildResult.state === 'passed' && /^[89]\./u.test(readiness?.gradleVersion ?? '') &&
                          <button type="button" className="code-text-button" disabled={busy !== null || cancelPending || buildReason !== null}
                            title="Run packaging again offline and verify the new APK before installation."
                            onClick={() => void buildNow('repackage')}>Repackage APK</button>}
                      </div>
                    ) : null}
                    {buildResult.output.length > 0 && <details className="code-android-output"><summary>{text.androidBuildOutput}</summary><pre>{buildResult.output}</pre></details>}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>

      <section className="code-android-section" aria-label={text.androidHost}>
        <h3 className="code-android-heading">{text.androidHost}</h3>
        {virtual === null ? (
          <AndroidVirtualStatusNotice checked={virtualChecked} loading={virtualLoading} error={virtualError} text={text} onRefresh={() => void refreshVirtual()} />
        ) : (
          <>
            <div className="code-android-chips">
              {statusChip(text.androidHypervisor, `${virtual.host.hypervisor.backend}${virtual.host.hypervisor.verified ? ` · ${text.androidVerified}` : ` · ${text.androidUnverified}`}`, virtual.host.hypervisor.verified)}
              {statusChip(text.androidHostRam, `${(virtual.host.memory.totalBytes / 1024 ** 3).toFixed(1)} GiB (${(virtual.host.memory.availableBytes / 1024 ** 3).toFixed(1)} ${text.androidAvailable})`, virtual.host.memory.sufficient)}
              {statusChip(text.androidHostDisk, virtual.host.disk.freeBytes === null ? null : `${(virtual.host.disk.freeBytes / 1024 ** 3).toFixed(1)} GiB`, virtual.host.disk.sufficient === true)}
              {statusChip(text.androidHostGpu, virtual.host.graphics.adapters[0] ?? null, virtual.host.graphics.adapters.length > 0)}
            </div>
            <p className="code-android-note" data-ready={virtual.host.hypervisor.verified}>{virtual.host.hypervisor.detail}</p>
            <dl className="code-android-facts">
              <dt>{text.androidAvdRoot}</dt><dd>{virtual.disk.avdRoot}</dd>
              <dt>{text.androidAvdDisk}</dt><dd>{formatBytes(virtual.disk.totalBytes)}{virtual.disk.freeBytes === null ? '' : ` · ${(virtual.disk.freeBytes / 1024 ** 3).toFixed(1)} GiB ${text.androidFree}`}</dd>
              <dt>{text.androidHostTools}</dt>
              <dd>{[
                `${text.androidAvdmanager}: ${virtual.tools.avdmanager ? text.androidPresent : text.androidMissing}`,
                `${text.androidEmulator}: ${virtual.tools.emulator ? text.androidPresent : text.androidMissing}`,
                `${text.androidAdb}: ${virtual.tools.adb ? text.androidPresent : text.androidMissing}`,
                `Flutter: ${virtual.tools.flutter ? text.androidPresent : text.androidMissing}`
              ].join(' · ')}</dd>
            </dl>
            {virtual.host.issues.length > 0 && (
              <ul className="code-android-missing">
                {virtual.host.issues.map((issue) => <li key={issue}>{issue}</li>)}
              </ul>
            )}
            {virtual.warnings.map((warning) => <p className="code-android-note" data-ready={false} key={warning}>{warning}</p>)}
            <p className="code-android-note">{text.androidHostNote}</p>
          </>
        )}
      </section>

      <section className="code-android-section" aria-label={text.androidVirtualDevices}>
        <h3 className="code-android-heading">{text.androidVirtualDevices}</h3>
        {virtual !== null && (
          <div className="code-android-pixel-setup" data-ready={pixelPackages.length === 0}>
            <div className="code-android-pixel-head">
              <Smartphone size={15} aria-hidden="true" />
              <strong>{text.androidPixelSetupTitle}</strong>
            </div>
            <p className="code-android-note">{text.androidPixelSetupBody}</p>
            <div className="code-android-actions">
              <button
                type="button"
                className="code-text-button code-android-primary"
                disabled={busy !== null || virtualBusy !== null || (pixelPreference?.profile === null && pixelPackages.length === 0)}
                title={pixelPreference?.profile === null && pixelPackages.length === 0 ? text.androidNoProfiles : (pixelPackages.length > 0 ? text.androidPixelSetupDownload : text.androidPixelSetupReady)}
                onClick={() => void setupPixelPhone()}
              >
                {busy === 'plan' ? <LoaderCircle size={14} className="code-spin" /> : <Smartphone size={14} />}
                {pixelPackages.length > 0 ? text.androidPixelSetupDownload : text.androidPixelSetupReady}
              </button>
              <span className="code-android-hint">
                {pixelPackages.length > 0 ? pixelPackages.join(' · ') : [pixelPreference?.installedImage?.id, pixelPreference?.profile?.id].filter((part) => part !== undefined && part !== null).join(' · ')}
              </span>
            </div>
            <p className="sx-phone-guide">Choose a Google Play image for store downloads. Create your Pixel, then select Open in IDE. Other images support compatible local APKs.</p>
            {!(virtual.tools.avdmanager || virtual.tools.emulator || virtual.tools.adb) && (
              <p className="code-android-note" data-ready={false}>{text.androidPixelSetupNeedsSdk}</p>
            )}
          </div>
        )}
        {virtual === null ? (
          <AndroidVirtualStatusNotice checked={virtualChecked} loading={virtualLoading} error={virtualError} text={text} onRefresh={() => void refreshVirtual()} />
        ) : (
          <>
            {virtual.avds.length === 0 ? (
              <p className="code-android-note">{text.androidNoAvds}</p>
            ) : (
              <ul className="code-android-avds">
                {virtual.avds.map((avd) => {
                  const runtime = virtual.emulators.find((entry) => entry.avd === avd.name)
                  const active = runtime !== undefined && (runtime.phase === 'starting' || runtime.phase === 'booting' || runtime.phase === 'running' || runtime.phase === 'stopping')
                  const canStart = virtual.tools.emulator && virtual.tools.adb && virtualBusy === null
                  return (
                    <li key={avd.name} className="code-android-avd">
                      <div className="code-android-avd-head">
                        <strong>{avd.name}</strong>
                        <span className="code-android-device-state" data-state={runtime?.phase ?? 'stopped'}>{runtime?.phase ?? 'stopped'}</span>
                      </div>
                      <span className="code-android-avd-meta">
                        {[avd.target, avd.tag === null ? null : `${avd.tag}/${avd.abi ?? '?'}`, avd.device, avd.sizeBytes === null ? null : formatBytes(avd.sizeBytes)].filter((part) => part !== null).join(' · ')}
                      </span>
                      {runtime?.error !== undefined && runtime.error !== null && <p className="code-android-error-text">{runtime.error}</p>}
                      <div className="code-android-actions">
                        {!active && <button type="button" className="code-text-button code-android-primary" disabled={!canStart}
                          onClick={()=>void emulatorAction('embed',avd.name,'start',true)}>
                          <Smartphone size={15} />{virtualBusy==='embed:'+avd.name ? 'Opening…' : 'Open in IDE'}
                        </button>}
                        {!active && (
                          <button type="button" className="code-text-button code-android-primary" disabled={!canStart} onClick={() => void emulatorAction('start', avd.name, 'start')}>
                            {virtualBusy === `start:${avd.name}` ? <LoaderCircle size={14} className="code-spin" /> : <Play size={14} />}
                            {text.androidStartEmulator}
                          </button>
                        )}
                        {active && runtime?.phase !== 'stopping' && (
                          <button type="button" className="code-text-button" disabled={virtualBusy !== null} onClick={() => void emulatorAction('stop', avd.name, 'stop')}>
                            {virtualBusy === `stop:${avd.name}` ? <LoaderCircle size={14} className="code-spin" /> : null}
                            {text.androidStopEmulator}
                          </button>
                        )}
                        {active && (
                          <button type="button" className="code-text-button" disabled={virtualBusy !== null} onClick={() => void emulatorAction('restart', avd.name, 'restart')}>
                            {virtualBusy === `restart:${avd.name}` ? <LoaderCircle size={14} className="code-spin" /> : null}
                            {text.androidRestartEmulator}
                          </button>
                        )}
                        {runtime?.serial !== undefined && runtime?.phase === 'running' && (
                          <button type="button" className="code-text-button" disabled={virtualBusy !== null || onlineDevice?.serial !== runtime.serial} title={deviceReason ?? 'Select this emulator in Devices before capturing.'} onClick={() => void captureScreenshot(runtime.serial)}>
                            {virtualBusy === `shot:${runtime.serial}` ? <LoaderCircle size={14} className="code-spin" /> : null}
                            {text.androidScreenshot}
                          </button>
                        )}
                        {pendingDelete === avd.name ? (
                          <>
                            <button type="button" className="code-text-button" disabled={virtualBusy !== null || active} onClick={() => void deleteAvd(avd.name)}>
                              {text.androidConfirmDelete}
                            </button>
                            <button type="button" className="code-text-button" onClick={() => setPendingDelete(null)}>{text.androidCancel}</button>
                          </>
                        ) : (
                          <button type="button" className="code-text-button" disabled={virtualBusy !== null || active} onClick={() => setPendingDelete(avd.name)}>
                            {text.androidDeleteAvd}
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}

            <h4 className="code-android-subheading">{text.androidCreateAvd}</h4>
            <label className="code-android-field">
              <span>{text.androidAvdName}</span>
              <input value={avdName} onChange={(event) => setAvdName(event.target.value)} placeholder="SXCLAW_Pixel" />
            </label>
            <label className="code-android-field">
              <span>{text.androidSystemImage}</span>
              <NativeSelect value={avdImage} onChange={(event) => setAvdImage(event.target.value)}>
                <option value="">{text.androidSelectImage}</option>
                {virtual.images.filter((image) => image.installed).map((image) => (
                  <option key={image.id} value={image.id} disabled={!image.compatible}>
                    {image.id} · {image.compatible ? (image.license === 'play' ? text.androidLicensePlay : text.androidLicenseSdk) : text.androidIncompatible}
                  </option>
                ))}
              </NativeSelect>
            </label>
            {(() => {
              const downloadable = virtual.images
                .filter((image) => !image.installed && image.compatible && (image.kind === 'google_apis' || image.kind === 'google_apis_playstore'))
                .sort((a, b) => (a.kind === 'google_apis_playstore' ? -1 : 0) - (b.kind === 'google_apis_playstore' ? -1 : 0))
                .slice(0, 4)
              if (downloadable.length === 0) return null
              return (
                <div className="code-android-note code-android-image-download">
                  <span>{text.androidDownloadImages}</span>
                  {downloadable.map((image) => (
                    <button key={image.id} type="button" className="code-text-button" disabled={busy !== null} title={text.androidImageDownload}
                      onClick={() => { setAvdImage(image.id); void downloadImage(image.id) }}>
                      {image.id}{image.bytes !== null ? ` · ${formatBytes(image.bytes)}` : ''}
                    </button>
                  ))}
                </div>
              )
            })()}
            <label className="code-android-field">
              <span>{text.androidHardwareProfile}</span>
              <NativeSelect value={avdProfile} onChange={(event) => { setAvdProfile(event.target.value); if (avdName === 'SXCLAW_Pixel') setAvdName(`SXCLAW_${event.target.value.replace(/[^A-Za-z0-9_-]/gu, '_')}`) }}>
                <option value="">{text.androidSelectProfile}</option>
                {virtual.profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>{profile.name} ({profile.id}){profile.pixel ? ' · Pixel' : ''}</option>
                ))}
              </NativeSelect>
            </label>
            <label className="code-android-approve">
              <input type="checkbox" checked={avdApproved} onChange={(event) => setAvdApproved(event.target.checked)} />
              {text.androidApproveAvd}
            </label>
            <div className="code-android-actions">
              <button
                type="button"
                className="code-text-button code-android-primary"
                disabled={virtualBusy !== null || !avdApproved || avdName.trim().length === 0 || avdImage.length === 0 || avdProfile.length === 0 || !virtual.tools.avdmanager || !virtual.tools.emulator || !virtual.tools.adb}
                onClick={() => void createAvd()}
              >
                {virtualBusy === 'create' ? <LoaderCircle size={14} className="code-spin" /> : <Smartphone size={14} />}
                {text.androidCreate}
              </button>
            </div>
            <p className="code-android-note">{text.androidAvdCreateNote}</p>
            {virtual.images.filter((image) => image.installed).length === 0 && <p className="code-android-note" data-ready={false}>{text.androidNoCompatibleImage}</p>}
            {virtual.profiles.length === 0 && <p className="code-android-note" data-ready={false}>{text.androidNoProfiles}</p>}
          </>
        )}
      </section>

      <section className="code-android-section" aria-label={text.androidDevices}>
        <h3 className="code-android-heading">{text.androidDevices}</h3>
        <div className="code-android-actions">
          <button type="button" className="code-text-button" onClick={() => void refreshDevices()} disabled={devicesLoading}>
            {devicesLoading ? <LoaderCircle size={14} className="code-spin" /> : <RefreshCw size={14} />}
            {text.androidRefreshDevices}
          </button>
          <span className="code-android-hint">{text.androidPhysicalFirst}</span>
        </div>
        {devices.length === 0 ? (
          <p className="code-android-note">{text.androidNoDevices}</p>
        ) : (
          <ul className="code-android-devices">
            {devices.map((entry) => {
              const managed = virtual?.emulators.find((candidate) => candidate.serial === entry.serial)
              return (
                <li key={entry.serial}>
                  <button
                    type="button"
                    className="code-android-device"
                    data-active={entry.serial === serial}
                    onClick={() => setSerial(entry.serial)}
                  >
                    <Smartphone size={14} aria-hidden="true" />
                    <span>{entry.model ?? entry.serial} · {entry.serial}{managed === undefined ? '' : ` · AVD ${managed.avd}`}</span>
                    <span className="code-android-device-state" data-state={entry.state}>{entry.state}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {deviceReason !== null && <p className="code-android-note" data-ready={false}>{deviceReason}</p>}
        {serial !== null && (
          <div className="code-android-device-actions">
            <label className="code-android-field">
              <span>{text.androidApplicationId}</span>
              <input value={launchPackage} readOnly placeholder="Build the selected application module" title="Package identity belongs to the current application build; it cannot be carried from another module." />
            </label>
            <label className="code-android-field">
              <span>Test class (optional)</span>
              <input value={testClass} maxLength={255} disabled={busy !== null} aria-invalid={invalidTest}
                onChange={e => setTestClass(e.target.value)} placeholder="All installed tests" spellCheck={false} />
            </label>
            {!invalidTest && <p className="code-android-note">For one method, use com.example.CartTest#checkout. Leave blank to run the suite.</p>}
            {invalidTest && <p className="code-android-note" role="alert">Include the package, for example com.example.checkout.CartTest.</p>}
            {launchPackage.length === 0 && <p className="code-android-note">Launch requires a current application APK and resolved package identity. Install that APK on the selected device first.</p>}
            <div className="code-android-actions">
              <button type="button" className="code-text-button code-android-primary" onClick={() => void launchApp()} disabled={busy !== null || onlineDevice === null || sourceStale || launchPackage.length === 0 || buildResult?.apk == null || module?.type !== 'application'} title={deviceReason ?? (launchPackage.length === 0 ? 'Build the selected application module and install its APK first.' : 'Launch the current module package on the selected device.')}>
                {busy === 'launch' ? <LoaderCircle size={14} className="code-spin" /> : <Play size={14} />}
                {text.androidLaunch}
              </button>
              <button type="button" className="code-text-button" onClick={() => void debugApp()} disabled={busy !== null || onlineDevice === null || sourceStale || !launchPackage || !buildResult?.apk}>Debug installed app…</button>
              <button type="button" className="code-text-button" disabled={busy !== null || !onlineDevice || sourceStale || !launchPackage || !buildResult?.apk || invalidTest} onClick={() => void launchApp('instrumentation')}>{busy === 'instrumentation' ? 'Checking tests…' : selectedTest ? 'Run test class…' : 'Test on device…'}</button>
              <button type="button" className="code-text-button" disabled={busy !== null || !onlineDevice || sourceStale || !launchPackage || !buildResult?.apk} onClick={() => void launchApp('performance')}>{busy === 'performance' ? 'Reading stats…' : 'Memory & frames'}</button>
              <p className="code-android-note">Install this build on the selected device. Launch it to sample performance. Device tests also require its matching .test APK already installed.</p>
              <button type="button" className="code-text-button" onClick={() => void readLogcat()} disabled={busy !== null || onlineDevice === null} title={deviceReason ?? 'Read genuine ADB logcat output.'}>
                {busy === 'logcat' ? <LoaderCircle size={14} className="code-spin" /> : <Terminal size={14} />}
                {text.androidLogcat}
              </button>
            </div>
            {logcat.length > 0 && <pre className="code-android-logcat">{logcat}</pre>}
          </div>
        )}
        <CodeDevicePreview comparisonSerial={comparisonDevice?.serial} phone={virtual?.emulators.find(e=>e.embedded && e.phase==='running' && e.serial===onlineDevice?.serial)?.avd} packageHint={launchPackage} serial={onlineDevice?.serial ?? null} text={text} captureRequest={captureRequest} />
        {onlineDevice && otherDevices.length > 0 && (
          <label className="code-android-field">
            <span>{text.androidCompareDevice}</span>
            <NativeSelect aria-label="Compare with another device" value={comparisonDevice?.serial ?? ''} onChange={event => setComparison(event.target.value)}>
              <option value="">{text.androidSinglePreview}</option>
              {otherDevices.map(entry => <option key={entry.serial} value={entry.serial}>{entry.model ?? entry.serial} · {entry.serial}</option>)}
            </NativeSelect>
          </label>
        )}
        {comparisonDevice && <CodeDevicePreview key={comparisonDevice.serial} serial={comparisonDevice.serial} text={text}
          label={text.androidCompareDevice} />}
      </section>

      <section className="code-android-section" aria-label={text.androidSdkPackages}>
        <h3 className="code-android-heading">{text.androidSdkPackages}</h3>
        <p className="code-android-note">{text.androidSdkNote}</p>
        <div className="code-android-actions">
          <button type="button" className="code-text-button" onClick={() => void loadSdk()} disabled={busy !== null}>
            {busy === 'sdk' ? <LoaderCircle size={14} className="code-spin" /> : <RefreshCw size={14} />}
            {text.androidLoadSdk}
          </button>
          {sdkPackages !== null && (
            <input
              className="code-android-search"
              value={sdkFilter}
              onChange={(event) => setSdkFilter(event.target.value)}
              placeholder={text.androidFilterPackages}
              aria-label={text.androidFilterPackages}
            />
          )}
        </div>
        {sdkPackages !== null && (
          <>
            <ul className="code-android-packages">
              {filteredPackages.map((entry) => {
                const checkedHere = chosen.includes(entry.path)
                return (
                  <li key={entry.path}>
                    <label className="code-android-package" data-installed={entry.installed}>
                      <input
                        type="checkbox"
                        checked={checkedHere}
                        disabled={entry.installed || (!checkedHere && chosen.length >= 10)}
                        onChange={() => togglePackage(entry.path)}
                      />
                      <code>{entry.path}</code>
                      <span className="code-android-package-version">{entry.version ?? ''}</span>
                      {entry.installed && <span className="code-android-installed">{text.androidInstalledLabel}</span>}
                    </label>
                  </li>
                )
              })}
            </ul>
            <div className="code-android-actions">
              <button type="button" className="code-text-button" onClick={() => void planInstall()} disabled={busy !== null || chosen.length === 0}>
                {text.androidPlanInstall} ({chosen.length})
              </button>
            </div>
          </>
        )}
        {plan !== null && (
          <div ref={installPlanRef} className="code-android-plan" role="group" aria-label={text.androidPlanTitle}>
            <h4>{text.androidPlanTitle}</h4>
            <code className="code-android-command">{plan.commandPreview}</code>
            <p>{plan.licenseNote}</p>
            {plan.licenseReview?.map(license => <section key={license.id}>
              <details><summary>{license.name} — review licence terms</summary><pre className="code-android-output-pre" style={{ maxHeight: 240, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{license.text}</pre></details>
              <label className="code-android-approve"><input type="checkbox" checked={acceptedLicenseIds.includes(license.id)} disabled={busy !== null} onChange={event => setAcceptedLicenseIds(ids => event.target.checked ? [...ids, license.id] : ids.filter(id => id !== license.id))} />I reviewed and accept {license.name}. sdkmanager will record this acceptance.</label>
            </section>)}
            <p>{plan.sizeNote}</p>
            {plan.freeDiskBytes !== null && <p>{text.androidHostDisk}: {(plan.freeDiskBytes / 1024 ** 3).toFixed(1)} GiB</p>}
            {plan.licenseFiles.length > 0 && <p>{text.androidLicenseFiles}: {plan.licenseFiles.join(', ')}</p>}
            <label className="code-android-approve">
              <input type="checkbox" checked={approved} onChange={(event) => setApproved(event.target.checked)} />
              {text.androidApproveInstall}
            </label>
            <div className="code-android-actions">
              <button type="button" className="code-text-button code-android-primary" onClick={() => void installPlan()} disabled={!approved || busy !== null || plan.licenseReview?.some(license => !acceptedLicenseIds.includes(license.id))}>
                {busy === 'install' ? <LoaderCircle size={14} className="code-spin" /> : null}
                {text.androidRunInstall}
              </button>
              <button type="button" className="code-text-button" onClick={() => void cancelInstall()} disabled={busy !== null && busy !== 'install'}>
                {text.androidCancelInstall}
              </button>
            </div>
            {installOutput.length > 0 && <pre className="code-android-output-pre">{installOutput}</pre>}
          </div>
        )}
      </section>

      <section className="code-android-section" aria-label="Flutter">
        <h3 className="code-android-heading">{text.flutter}</h3>
        <p className="code-android-note">{text.flutterNotVerified}</p>
        <div className="code-android-actions">
          <button type="button" className="code-text-button" onClick={() => void loadFlutter()} disabled={flutterBusy !== null}>
            {flutterBusy === 'status' ? <LoaderCircle size={14} className="code-spin" /> : <RefreshCw size={14} />}
            {text.flutterLoad}
          </button>
          {flutter !== null && <span className="code-android-hint">{flutter.version === null ? text.androidMissing : `Flutter ${flutter.version}`}</span>}
        </div>
        {flutter !== null && (flutter.message || !flutter.available) && (
          <p className="code-android-note" role="status" data-ready={false}>{flutter.message ?? text.flutterUnavailable}</p>
        )}
        {flutterProjects.length > 0 && (
          <label className="code-android-field">
            <span>{text.flutterProject}</span>
            <NativeSelect
              aria-label={text.flutterProject}
              value={flutterSelection.project === '' ? '.' : flutterSelection.project ?? ''}
              onChange={(event) => updateFlutterSelection(reconcileFlutterSelection({ project: event.target.value === '.' ? '' : event.target.value, target: null, deviceId: flutterSelectionRef.current.deviceId }, flutterProjects))}
            >
              {flutterProjects.map((project) => (
                <option key={project.id} value={project.path || '.'}>{project.name} · {project.kind.replace(/-/gu, ' ')}</option>
              ))}
            </NativeSelect>
          </label>
        )}
        {selectedFlutterProject !== null && selectedFlutterProject.kind === 'flutter-application' && selectedFlutterProject.entryCandidates.length > 0 && (
          <label className="code-android-field">
            <span>Entry point</span>
            <NativeSelect
              aria-label="Flutter entry point"
              value={flutterTargetValid ? flutterTarget : ''}
              onChange={(event) => setFlutterTarget(event.target.value)}
            >
              {selectedFlutterProject.entryCandidates.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
            </NativeSelect>
          </label>
        )}
        {flutter !== null && flutter.available && (
          <>
            {flutter.devices.length === 0 ? (
              !flutter.message && <p className="code-android-note">{text.flutterNoDevices}</p>
            ) : (
              <ul className="code-android-devices">
                {flutter.devices.map((device) => (
                  <li key={device.id}>
                    <button
                      type="button"
                      className="code-android-device"
                      data-active={device.id === flutterSelection.deviceId}
                      onClick={() => setFlutterDevice(device.id)}
                    >
                      <Smartphone size={14} aria-hidden="true" />
                      <span>{device.name} ({device.id})</span>
                      <span className="code-android-device-state">{device.emulator ? text.androidEmulator : text.androidPhysical}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {selectedFlutterProject !== null && (
              <dl className="code-android-facts">
                <dt>Pub state</dt>
                <dd>{!selectedFlutterProject.packageConfig.present ? 'Package configuration missing' : !selectedFlutterProject.packageConfig.parsed ? 'Package configuration is invalid; run Pub get.' : `${selectedFlutterProject.packageConfig.packages} configured; freshness not verified`}</dd>
                {selectedFlutterProject.packageConfig.missingPackages.length > 0 && <><dt>Missing packages</dt><dd>{selectedFlutterProject.packageConfig.missingPackages.join(', ')}</dd></>}
                {selectedFlutterProject.packageConfig.unavailableRoots > 0 && <><dt>Unavailable roots</dt><dd>{selectedFlutterProject.packageConfig.unavailableRoots}</dd></>}
                <dt>{text.flutterDevice}</dt>
                <dd>{flutterSelection.deviceId ?? text.flutterNoDevice}</dd>
                <dt>{text.flutterVmService}</dt>
                <dd>{flutterRun?.wsUri ?? '—'}</dd>
              </dl>
            )}
            <div className="code-android-actions">
              <button
                type="button"
                className="code-text-button code-android-primary"
                onClick={() => void runFlutter()}
                disabled={flutterBusy !== null || !flutterRunReady || flutterRun?.phase === 'started' || flutterRun?.phase === 'starting'}
                title={!flutterRunReady ? 'Select a Flutter application, resolved dependencies, an entry point and an available device; Android targets require the exact serial online.' : undefined}
              >
                {flutterBusy === 'run' ? <LoaderCircle size={14} className="code-spin" /> : <Play size={14} />}
                {text.flutterRun}
              </button>
              <button type="button" className="code-text-button" onClick={() => void flutterCommand('hot-reload')} disabled={flutterBusy !== null || flutterRun?.appId === null || flutterRun?.appId === undefined || flutterRun?.phase !== 'started'}>
                {flutterBusy === 'hot-reload' ? <LoaderCircle size={14} className="code-spin" /> : null}
                {text.flutterHotReload}
              </button>
              <button type="button" className="code-text-button" onClick={() => void flutterCommand('hot-restart')} disabled={flutterBusy !== null || flutterRun?.appId === null || flutterRun?.appId === undefined || flutterRun?.phase !== 'started'}>
                {flutterBusy === 'hot-restart' ? <LoaderCircle size={14} className="code-spin" /> : null}
                {text.flutterHotRestart}
              </button>
              <button type="button" className="code-text-button" onClick={() => void flutterCommand('stop')} disabled={flutterBusy !== null || flutterRun === null || flutterRun.phase === 'stopped' || flutterRun.phase === 'failed'}>
                {flutterBusy === 'stop' ? <LoaderCircle size={14} className="code-spin" /> : null}
                {text.flutterStop}
              </button>
            </div>
            {flutterRun !== null && (
              <div className="code-android-build">
                <p className="code-android-note" data-ready={flutterRun.phase === 'started'}>{flutterRun.phase}{flutterRun.error === null ? '' : ` — ${flutterRun.error}`}</p>
                {flutterRun.events.length > 0 && (
                  <ul className="code-android-diagnostics">
                    {flutterRun.events.slice(-8).map((event, index) => (
                      <li key={`${event.at}:${index}`} className="code-android-diagnostic">
                        <span className="code-android-diagnostic-source">{event.kind}</span>
                        <span>{event.message}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <p className="code-android-note">{text.flutterDebugUnavailable}</p>
          </>
        )}
      </section>
    </div>
  )
}
