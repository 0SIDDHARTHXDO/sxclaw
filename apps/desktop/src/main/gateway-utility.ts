import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openDatabase, type ScheduleRecord } from '@openassist/database'
import {
  gatewayExecutionCancelSchema,
  gatewayExecutionRequestCorrelationSchema,
  gatewayExecutionResultSchema,
  gatewayHandshakeChallengeSchema,
  gatewayRequestSchema,
  gatewayResponseSchema,
  gatewayTransportEventSchema,
  type GatewayResponse
} from '@openassist/shared-contracts'
import { ChannelOrchestrator, type ScheduleExecutionCorrelation } from '@openassist/gateway'
import { GatewayManager } from './gateway-manager'
import { createGatewayHandshakeProof } from './gateway-process-controller'


const databasePath = process.env.OPENASSIST_GATEWAY_DATABASE_PATH
const heartbeatPath = process.env.OPENASSIST_GATEWAY_HEARTBEAT_PATH

if (databasePath === undefined || heartbeatPath === undefined || process.parentPort === undefined) {
  process.exitCode = 1
} else {
  process.parentPort.once('message', ({ ports }) => {
    const port = ports[0]
    if (port === undefined) {
      process.exitCode = 1
      return
    }

    const database = openDatabase(databasePath)
    const pendingExecutions = new Map<
      string,
      {
        resolve: (value: { sessionId?: string; ledgerRunId?: string; outputSummary?: string }) => void
        reject: (error: Error) => void
        abort: () => void
        correlation: ScheduleExecutionCorrelation
      }
    >()
    let authenticated = false
    let shuttingDown = false

    const postResponse = (response: GatewayResponse): void => {
      port.postMessage(gatewayResponseSchema.parse(response))
    }

    const executeSchedule = async (
      schedule: ScheduleRecord,
      signal: AbortSignal,
      correlation: ScheduleExecutionCorrelation
    ): Promise<{ sessionId?: string; ledgerRunId?: string; outputSummary?: string }> => {
      const executionId = correlation.gatewayExecutionId
      const requestCorrelation = gatewayExecutionRequestCorrelationSchema.parse({
        scheduleRunId: correlation.scheduleRunId,
        gatewayExecutionId: executionId
      })
      return await new Promise((resolve, reject) => {
        const abort = (): void => {
          port.postMessage(gatewayExecutionCancelSchema.parse({
            type: 'gateway_execution_cancel',
            executionId
          }))
          pendingExecutions.delete(executionId)
          reject(new Error('The scheduled execution was cancelled.'))
        }

        pendingExecutions.set(executionId, { resolve, reject, abort, correlation })
        signal.addEventListener('abort', abort, { once: true })
        port.postMessage({
          type: 'gateway_execution_request',
          executionId,
          correlation: requestCorrelation,
          schedule
        })
      })
    }

    const channels = new ChannelOrchestrator({
      database,
      workspaceRoot: () => null,
      approvals: { request: async () => false },
      runTurn: async () => {
        throw new Error('Channel model execution is unavailable in this safe gateway slice.')
      }
    })

    const gateway = new GatewayManager({
      database,
      channels,
      readHeartbeat: async () => {
        try {
          return await readFile(join(heartbeatPath, 'HEARTBEAT.md'), 'utf8')
        } catch {
          return ''
        }
      },
      executeSchedule,
      emit: (event) => {
        if (!authenticated) return
        port.postMessage(gatewayTransportEventSchema.parse({ type: 'gateway_event', event }))
      }
    })

    const close = async (timeoutMs: number, closePort = true): Promise<void> => {
      if (shuttingDown) return
      shuttingDown = true
      await gateway.drainAndStop(timeoutMs)
      for (const execution of pendingExecutions.values()) execution.abort()
      pendingExecutions.clear()
      database.close()
      if (closePort) port.close()
    }

    port.on('message', (event) => {
      if (!authenticated) {
        const challenge = gatewayHandshakeChallengeSchema.safeParse(event.data)
        if (!challenge.success) {
          void close(100)
          return
        }
        port.postMessage({
          type: 'gateway_handshake_response',
          proof: createGatewayHandshakeProof(challenge.data.token)
        })
        authenticated = true
        gateway.start()
        return
      }

      const executionResult = gatewayExecutionResultSchema.safeParse(event.data)
      if (executionResult.success) {
        const pending = pendingExecutions.get(executionResult.data.executionId)
        if (pending === undefined) return
        if (
          pending.correlation.scheduleRunId !== executionResult.data.correlation.scheduleRunId
          || pending.correlation.gatewayExecutionId !== executionResult.data.correlation.gatewayExecutionId
        ) {
          pending.reject(new Error('The scheduled execution correlation did not match.'))
        } else if (executionResult.data.ok) {
          pending.resolve({
            ...(executionResult.data.data?.sessionId === undefined ? {} : { sessionId: executionResult.data.data.sessionId }),
            ...(executionResult.data.data?.ledgerRunId === undefined ? {} : { ledgerRunId: executionResult.data.data.ledgerRunId }),
            ...(executionResult.data.data?.outputSummary === undefined ? {} : { outputSummary: executionResult.data.data.outputSummary })
          })
        } else {
          const failure = new Error(executionResult.data.error?.message ?? 'The scheduled execution failed.') as Error & {
            readonly ledgerRunId?: string
          }
          if (executionResult.data.error?.ledgerRunId !== undefined) {
            Object.defineProperty(failure, 'ledgerRunId', {
              value: executionResult.data.error.ledgerRunId,
              enumerable: true
            })
          }
          pending.reject(failure)
        }
        pendingExecutions.delete(executionResult.data.executionId)
        return
      }

      const request = gatewayRequestSchema.safeParse(event.data)
      if (!request.success) return

      void (async () => {
        try {
          const command = request.data.command
          let data: unknown
          switch (command.command) {
            case 'health':
              data = gateway.health()
              break
            case 'list_schedules':
              data = gateway.listSchedules()
              break
            case 'create_schedule':
              data = gateway.createSchedule(command.input)
              break
            case 'update_schedule':
              data = gateway.updateSchedule(command.input)
              break
            case 'delete_schedule':
              data = gateway.deleteSchedule(command.input.id)
              break
            case 'run_now':
              data = gateway.runNow(command.input.id)
              break
            case 'list_runs':
              data = gateway.listRuns(command.input.id)
              break
            case 'cancel_run':
              data = gateway.cancelRun(command.input.runId)
              break
            case 'get_heartbeat':
              data = gateway.heartbeat()
              break
            case 'set_heartbeat_enabled':
              data = gateway.setHeartbeatEnabled(command.enabled)
              break
            case 'list_channels':
              data = gateway.channels()
              break
            case 'start_channel':
              data = await gateway.startChannel(command.input.channelId)
              break
            case 'stop_channel':
              data = await gateway.stopChannel(command.input.channelId)
              break
            case 'restart_channel':
              data = await gateway.restartChannel(command.input.channelId)
              break
            case 'drain':
              await gateway.drainAndStop(command.timeoutMs)
              data = null
              break
            case 'shutdown':
              await close(command.timeoutMs, false)
              postResponse({ type: 'gateway_response', id: request.data.id, ok: true, data: null })
              port.close()
              return
          }
          postResponse({ type: 'gateway_response', id: request.data.id, ok: true, data })
        } catch (error) {
          postResponse({
            type: 'gateway_response',
            id: request.data.id,
            ok: false,
            error: {
              code: 'E-GATEWAY-COMMAND',
              message: error instanceof Error ? error.message : 'The gateway command failed.'
            }
          })
        }
      })()
    })

    port.start()
  })
}
