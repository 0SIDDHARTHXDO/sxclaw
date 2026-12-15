import { readPublicPage } from './operator-reader'
import { app, dialog } from 'electron'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { defaultExecVector } from '@openassist/computer-use'
import { verifyModelGeneration } from '@openassist/providers'
import { makeVisionChallenge } from './vision-challenge'
import { mediaRunner, mediaTypes, resolveTools } from './team-media'
import { teamWork } from './team-work'
import { executeWorker, type TeamModel } from './team-workers'

type Options = {
  root: string
  model: TeamModel
  canSee: boolean
  choices: () => { value: string; label: string }[]
  connect: (value: string) => Promise<TeamModel | null>
  paused: () => boolean
  approve: (description: string, signal: AbortSignal) => Promise<boolean>
  progress: (text: string) => void
  search?: ((query: string, signal: AbortSignal) => Promise<string>) | undefined
  preferences: () => string
}
export function teamDesktop(options: Options) {
  let bin: Promise<string> | undefined
  let lastDialog: Promise<unknown> = Promise.resolve()
  const oneDialog = <T>(show: () => Promise<T>) => {
    const next = lastDialog.then(show)
    lastDialog = next.catch(() => {})
    return next
  }
  return async (args: Record<string, unknown>, signal: AbortSignal) => {
    const ready = async () => {
      signal.throwIfAborted()
      while (options.paused()) {
        await delay(150, undefined, { signal })
      }
    }
    const approve = async (text: string) => {
      await ready()
      const yes = await oneDialog(() => {
        signal.throwIfAborted()
        return options.approve(text, signal)
      })
      await ready()
      return yes
    }
    const media = async () => {
      bin ??= (async () => {
        try {
          return await resolveTools()
        } catch {
          if (
            !(await approve(
              'Media workers need FFmpeg. Install the Gyan.FFmpeg package from WinGet for this Windows user and accept its package and source agreements?'
            ))
          )
            throw Error('Media tools are missing. Install Gyan.FFmpeg, then resume this job.')
          const result = await defaultExecVector(
            'winget',
            [
              'install',
              '--id',
              'Gyan.FFmpeg',
              '--exact',
              '--source',
              'winget',
              '--scope',
              'user',
              '--silent',
              '--accept-source-agreements',
              '--accept-package-agreements'
            ],
            { signal, timeoutMs: 600000 }
          )
          if (result.code !== 0)
            throw Error(
              'WinGet could not install Gyan.FFmpeg. Install it from your Windows package manager, then resume.'
            )
          return resolveTools()
        }
      })().catch((e) => {
        bin = undefined
        throw e
      })
      return mediaRunner(await bin)
    }
    // Ask for a reviewer only if a worker actually requests frame analysis.
    const vision = async (source: string) => {
      let model = options.model
      if (!options.canSee) {
        const candidates = options.choices()
        if (!candidates.length)
          throw Error(
            'Add a local or hosted vision model for frame review. Geometry, cuts and text-based edits can run independently.'
          )
        const answer = await oneDialog(() => {
          signal.throwIfAborted()
          return dialog.showMessageBox({
            type: 'question',
            title: 'Choose a visual reviewer',
            message: 'Which model should inspect sample frames from ' + basename(source) + '?',
            buttons: [...candidates.map((c) => c.label), 'Cancel'],
            defaultId: candidates.length,
            cancelId: candidates.length
          })
        })
        const picked = candidates[answer.response]
        if (!picked) throw Error('Frame review cancelled.')
        await ready()
        const alternative = await options.connect(picked.value)
        if (!alternative) throw Error('Selected reviewer is unavailable.')
        model = alternative
        const result = await verifyModelGeneration(
          model.adapter,
          model.model,
          signal,
          () => performance.now(),
          makeVisionChallenge()
        )
        if (!result.capabilities.includes('vision'))
          throw Error(
            'The chosen reviewer could not read the synthetic image. Choose another model when resuming.'
          )
      }
      if (
        !(await approve(
          'Share up to three 640-pixel preview frames from ' +
            basename(source) +
            ' with ' +
            model.adapter.label +
            ' / ' +
            model.model +
            ' for visual review?'
        ))
      )
        throw Error('Frame sharing declined.')
      return model
    }
    return teamWork(args, {
      stateDir: join(options.root, 'work-plans'),
      outputDir: join(app.getPath('documents'), 'SXCLAW', 'Deliveries'),
      signal,
      ready,
      approve,
      status: options.progress,
      chooseSource: async (name) => {
        await ready()
        const pick = await dialog.showOpenDialog({
          title: 'Select media for ' + name,
          properties: ['openFile'],
          filters: [{ name: 'Media', extensions: mediaTypes }]
        })
        await ready()
        if (pick.canceled || !pick.filePaths[0]) throw Error('Media selection cancelled.')
        return pick.filePaths[0]
      },
      execute: async (input) =>
        executeWorker(input, {
          model: options.model,
          page: readPublicPage,
          media,
          vision,
          preferences: options.preferences(),
          search: options.search
        })
    })
  }
}
