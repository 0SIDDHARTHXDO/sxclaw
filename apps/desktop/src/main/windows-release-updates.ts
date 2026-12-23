import { releaseAsset } from './windows-release-asset'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, shell } from 'electron'
import updaterPackage from 'electron-updater'
import type { UpdateCheckResult } from '@openassist/shared-contracts'

type Snapshot = Extract<UpdateCheckResult, { ok: true }>['data']

export class WindowsReleaseUpdates {
  private state: Snapshot = { phase: 'idle', version: '', upToDate: false, message: 'Waiting for a release check.' }
  private client?: typeof updaterPackage.autoUpdater
  private checking: Promise<void> | undefined
  private installer: string | undefined
  private checksum?: string
  private installRequested = false

  private updater() {
    if (this.client) return this.client
    const client = updaterPackage.autoUpdater
    client.autoDownload = false
    client.autoInstallOnAppQuit = false
    client.channel = 'latest'
    client.allowDowngrade = false
    client.disableDifferentialDownload = true
    client.on('error', () => { /* The initiating operation handles its rejection. */ })
    client.on('download-progress', progress => {
      if (this.state.phase !== 'downloading') return
      this.state = { ...this.state, percent: Math.max(0, Math.min(100, Math.round(progress.percent))),
        transferred: progress.transferred, ...(progress.total ? {total: progress.total} : {}), bytesPerSecond: progress.bytesPerSecond }
    })
    this.client = client
    return client
  }

  private async check() {
    if (this.state.phase === 'downloading' || this.state.phase === 'ready') return
    try {
      const result = await this.updater().checkForUpdates()
      if (!result) throw new Error('Unavailable')
      if (!result.isUpdateAvailable) {
        this.state = { phase: 'current', version: app.getVersion(), upToDate: true, message: 'You have the latest published version.' }
        return
      }
      const { version, files, releaseNotes } = result.updateInfo
      const installer = releaseAsset(version, files)
      this.checksum = installer.sha512
      this.state = { phase: 'available', version, ...(installer.size ? {total:installer.size} : {}), upToDate: false, ...(typeof releaseNotes === 'string' ? { releaseNotes: releaseNotes.slice(0, 4000) } : {}), message: 'A new Windows update is available.' }
    } catch {
      this.state = { phase: 'failed', version: app.getVersion(), upToDate: false, message: 'Could not check the release website. Try again later.' }
    }
  }

  private async download() {
    this.state = { ...this.state, phase: 'downloading', percent: 0, transferred: 0, bytesPerSecond: 0, message: 'Downloading the Windows installer.' }
    try {
      const files = await this.updater().downloadUpdate()
      this.installer = files.find(file => file.toLowerCase().endsWith('.exe'))
      if (!this.installer) throw new Error('Missing installer')
      this.state = { ...this.state, phase: 'ready', percent: 100, transferred: this.state.total ?? this.state.transferred ?? 0, bytesPerSecond: 0, message: 'Update downloaded. Open the installer when ready.' }
    } catch {
      this.installer = undefined
      this.state = { ...this.state, phase: 'available', percent: 0, transferred: 0, bytesPerSecond: 0, message: 'Download or verification failed. Retry the download.' }
    }
  }

  async run(action: unknown = 'check'): Promise<UpdateCheckResult> {
    if (!this.state.version) this.state.version = app.getVersion()
    if (!app.isPackaged || process.platform !== 'win32') return {
      ok: false, error: { code: 'E-UPDATE-PLATFORM', message: 'Install the Windows release to check for updates.' }
    }
    // A Store install must never replace itself with the website's NSIS installer.
    // The unpacked validation payload has no Windows package identity yet.
    if (process.windowsStore || (process.resourcesPath && existsSync(join(process.resourcesPath, 'sxclaw-local-msix.json')))) {
      return { ok: true, data: {
        phase: 'idle', version: this.state.version, upToDate: false,
        message: process.windowsStore
          ? 'Microsoft Store manages updates for Store installations.'
          : 'EXE updates are disabled in this local MSIX validation build.'
      } }
    }
    if (action === 'check' && !existsSync(join(process.resourcesPath, 'app-update.yml'))) {
      this.state = {
        phase: 'failed', version: app.getVersion(), upToDate: false,
        message: 'This installation is missing its update settings. Save your work and reinstall SXCLAW from https://www.sxclawai.com/.'
      }
      return { ok: true, data: { ...this.state } }
    }
    if (action === 'check') {
      this.checking ??= this.check().finally(() => { this.checking = undefined })
      await this.checking
    } else if (action === 'download' && this.state.phase === 'available' && !this.checking) {
      void this.download()
    } else if (action === 'install' && this.state.phase === 'ready' && !this.installRequested) {
      this.installRequested = true
      setImmediate(() => app.quit())
    }
    return { ok: true, data: { ...this.state } }
  }

  cancelInstall() { this.installRequested = false }

  // Called only after all workspace windows have approved closing their editors.
  async openRequestedInstaller(): Promise<boolean> {
    if (!this.installRequested) return true
    this.cancelInstall()
    try {
      if (!this.installer) throw new Error('Missing download')
      const hash = createHash('sha512')
      for await (const chunk of createReadStream(this.installer)) hash.update(chunk)
      if (hash.digest('base64') !== this.checksum) throw new Error('Checksum mismatch')
      const error = await shell.openPath(this.installer)
      if (error) throw new Error(error)
      return true
    } catch {
      this.installer = undefined
      this.state = { ...this.state, phase: 'available', percent: 0, transferred: 0, bytesPerSecond: 0, message: 'The installer could not be opened. Download it again.' }
      return false
    }
  }
}
