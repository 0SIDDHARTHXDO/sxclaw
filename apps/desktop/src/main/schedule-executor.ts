import type { OpenAssistDatabase, ProviderRecord, ScheduleRecord } from '@openassist/database'
import { GatewayError, validateCronExpression, type ScheduleExecutionCorrelation, type ScheduleExecutionResult } from '@openassist/gateway'
import type { ChatService } from './chat-service'
import { appendLedgerEvent } from './run-ledger'
import { cachedProviderModels } from './provider-model-settings'

export class ScheduleExecutionError extends Error {
  readonly code: string | undefined
  readonly ledgerRunId: string | undefined

  constructor(message: string, ledgerRunId: string | undefined, code?: string) {
    super(message)
    this.name = 'ScheduleExecutionError'
    this.code = code
    this.ledgerRunId = ledgerRunId
  }
}

export interface ScheduleFailureNotification {
  readonly title: string
  readonly body: string
}

/** Emitted once when a scheduled run finishes successfully (mirrors the failure shape). */
export interface ScheduleCompletionNotification {
  readonly title: string
  readonly body: string
}

export interface ScheduleExecutorDependencies {
  readonly database: OpenAssistDatabase
  readonly chat: ChatService
  readonly notifyFailure?: (notification: ScheduleFailureNotification) => void
  readonly notifyCompleted?: (notification: ScheduleCompletionNotification) => void
}

const isConfigured = (provider: ProviderRecord): boolean =>
  (provider.kind === 'ollama' || provider.kind === 'local' || provider.keyRef !== null) &&
  provider.defaultModel !== null

export const resolveScheduleProvider = (
  database: OpenAssistDatabase,
  requestedModel: string | null
): { readonly provider: ProviderRecord; readonly model: string } => {
  const all = database.providers.list()
  const enabled = all.filter((provider) => provider.enabled && isConfigured(provider))
  const slash = requestedModel?.indexOf('/') ?? -1
  // Use the same providerId/modelId identity as IDE chat. Legacy model-only rows
  // remain valid only when exactly one configured provider can serve them.
  const providerId = slash > 0 ? requestedModel!.slice(0, slash) : null
  const exact = providerId !== null && (all.some(provider => provider.id === providerId) || /^[0-9a-f-]{36}$/iu.test(providerId))
  const model = exact ? requestedModel!.slice(slash + 1) : requestedModel
  const candidates = enabled.filter(provider =>
    (!exact || provider.id === providerId) &&
      (model === null || provider.defaultModel === model ||
       (exact && cachedProviderModels(provider).some(entry=>entry.id===model)))
  )
  if (candidates.length > 1) {
    throw new GatewayError('SCHEDULE_PROVIDER_AMBIGUOUS', 'More than one configured provider matches this schedule. Select an exact provider/model in the task settings.')
  }
  const provider = candidates[0]
  if (provider === undefined || provider.defaultModel === null) {
    throw new GatewayError('SCHEDULE_PROVIDER_NOT_FOUND', 'The selected configured provider/model is unavailable. No alternate provider was used.')
  }
  return { provider, model: model ?? provider.defaultModel }
}

export class AppScheduleExecutor {
  readonly #database: OpenAssistDatabase
  readonly #chat: ChatService
  readonly #notifyFailure: ((notification: ScheduleFailureNotification) => void) | undefined
  readonly #notifyCompleted: ((notification: ScheduleCompletionNotification) => void) | undefined

  constructor(dependencies: ScheduleExecutorDependencies) {
    this.#database = dependencies.database
    this.#chat = dependencies.chat
    this.#notifyFailure = dependencies.notifyFailure
    this.#notifyCompleted = dependencies.notifyCompleted
  }

  async execute(
    schedule: ScheduleRecord,
    signal: AbortSignal,
    correlation?: ScheduleExecutionCorrelation
  ): Promise<ScheduleExecutionResult> {
    const ledgerRunId = this.#chat.beginIsolatedScheduleLedger({
      requestedModel: schedule.model,
      ...(correlation === undefined ? {} : {
        scheduleRunId: correlation.scheduleRunId,
        gatewayExecutionId: correlation.gatewayExecutionId
      })
    })
    let enteredChatExecution = false
    try {
      if (schedule.kind === 'cron') validateCronExpression(schedule.cronExpression ?? '', schedule.timezone)
      if (schedule.deliveryKind === 'channel') {
        throw new GatewayError(
          'SCHEDULE_CHANNEL_UNSUPPORTED',
          'Channel delivery is unavailable until an authorized channel target is configured.'
        )
      }

      const selection = resolveScheduleProvider(this.#database, schedule.model)
      enteredChatExecution = true
      const result = await this.#chat.runIsolatedSchedule({
        scheduleId: schedule.id,
        scheduleName: schedule.name,
        provider: selection.provider,
        model: selection.model,
        prompt: schedule.prompt,
        ...(correlation === undefined ? {} : {
          scheduleRunId: correlation.scheduleRunId,
          gatewayExecutionId: correlation.gatewayExecutionId
        }),
        ...(ledgerRunId === undefined ? {} : { ledgerRunId }),
        signal
      })
      // A finished run announces itself once, mirroring the failure path. Guarded by
      // !signal.aborted so a run cancelled at the tape's end never reports "finished".
      // The 50k-char persisted summary is trimmed to a notification-sized preview; an
      // empty summary falls back to a plain confirmation rather than a blank body.
      if (!signal.aborted) {
        const preview = result.outputSummary?.trim() ?? ''
        this.#notifyCompleted?.({
          title: `Task ${schedule.name} finished`,
          body: preview.length > 0
            ? (preview.length > 200 ? `${preview.slice(0, 199)}…` : preview)
            : 'The scheduled task finished successfully.'
        })
      }
      return result
    } catch (error) {
      if (!enteredChatExecution && ledgerRunId !== undefined) {
        appendLedgerEvent(this.#database, ledgerRunId, 'run.failed', {
          status: 'error',
          finishReason: 'preflight_failure'
        })
      }
      const failure = new ScheduleExecutionError(
        error instanceof Error ? error.message : 'The scheduled task failed.',
        ledgerRunId,
        error instanceof GatewayError ? error.code : undefined
      )
      if (!signal.aborted) {
        this.#notifyFailure?.({
          title: `Task ${schedule.name} failed`,
          body: failure.message
        })
      }
      throw failure
    }
  }
}
