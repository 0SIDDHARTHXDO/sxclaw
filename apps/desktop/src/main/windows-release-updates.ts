import { checkWindowsPublisher, type InstallerTrust } from './windows-update-trust'
import { websiteAsset, verifyInstaller, type InstallerIntegrity } from './windows-release-asset'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, dialog, shell } from 'electron'
import updaterPackage from 'electron-updater'
import type { UpdateCheckResult } from '@openassist/shared-contracts'

type Snapshot = Extract<UpdateCheckResult, { ok: true }>['data']

export class WindowsReleaseUpdates {
  private state: Snapshot = { phase: 'idle', version: '', upToDate: false, message: 'Waiting for a release check.' }
  private client?: typeof updaterPackage.autoUpdater
  private checking: Promise<void> | undefined
  private installer: string | undefined
  private integrity: InstallerIntegrity | undefined
  private installRequested = false
  private reviewing = false
  private trust: InstallerTrust | undefined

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
      const installer = websiteAsset(version, files)
      this.integrity = { sha512: installer.sha512, size: installer.size! }
      this.state = { phase: 'available', version, ...(installer.size ? {total:installer.size} : {}), upToDate: false, ...(typeof releaseNotes === 'string' ? { releaseNotes: releaseNotes.slice(0, 4000) } : {}), message: 'A new Windows update is available.' }
    } catch {
      this.state = { phase: 'failed', version: app.getVersion(), upToDate: false, message: 'Could not check the release website. Try again later.' }
    }
  }

  private async download() {
    this.state = { ...this.state, phase: 'downloading', percent: 0, transferred: 0, bytesPerSecond: 0, message: 'Downloading the Windows installer.' }
    try {
      const files = await this.updater().downloadUpdate()
      const installers = files.filter(file => file.toLowerCase().endsWith('.exe'))
      const path = installers[0]
      if (!path || installers.length !== 1 || !this.integrity) throw new Error('Expected one installer')
      await verifyInstaller(path, this.integrity)
      this.trust = await checkWindowsPublisher(app.getPath('exe'), path)
      this.installer = path
      const message = this.trust === 'unsigned'
        ? 'Downloaded. This installer is unsigned. Windows cannot verify the publisher.'
        : 'Update downloaded. Open the installer when ready.'
      this.state = { ...this.state, phase: 'ready', percent: 100, transferred: this.integrity.size,
        total: this.integrity.size, bytesPerSecond: 0, message }
    } catch {
      this.installer = undefined
      this.trust = undefined
      this.state = { ...this.state, phase: 'available', percent: 0, transferred: 0, bytesPerSecond: 0, message: 'Download or verification failed. Check your connection and Windows publisher status before retrying.' }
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
    } else if (action === 'install' && this.state.phase === 'ready' && this.trust && !this.installRequested && !this.reviewing) {
      if (this.trust !== 'same-publisher') {
        this.reviewing = true
        try {
          const unsigned = this.trust === 'unsigned'
          const decision = await dialog.showMessageBox({
            type: 'warning', title: 'Review SXCLAW update',
            message: unsigned ? 'This installer is unsigned' : 'This is your first signed update',
            detail: 'SXCLAW ' + this.state.version + (unsigned
              ? ' passed the download integrity check. Windows cannot verify who published it. Cancel if you are unsure.'
              : ' has a valid signature. Your installed copy is unsigned, so the previous publisher cannot be compared.'),
            buttons: ['Cancel', 'Open installer'], defaultId: 0, cancelId: 0, noLink: true
          })
          if (decision.response !== 1) return { ok: true, data: { ...this.state } }
        } catch {
          return { ok: true, data: { ...this.state, message: 'Could not confirm the publisher. Installation cancelled.' } }
        } finally { this.reviewing = false }
      }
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
      if (!this.installer || !this.integrity) throw new Error('Missing download')
      if (!this.trust || await checkWindowsPublisher(app.getPath('exe'), this.installer) !== this.trust) {
        throw new Error('Publisher status changed')
      }
      await verifyInstaller(this.installer, this.integrity)
      const error = await shell.openPath(this.installer)
      if (error) throw new Error(error)
      return true
    } catch {
      this.installer = undefined
      this.trust = undefined
      this.state = { ...this.state, phase: 'available', percent: 0, transferred: 0, bytesPerSecond: 0, message: 'The installer could not be opened. Download it again.' }
      return false
    }
  }
}
