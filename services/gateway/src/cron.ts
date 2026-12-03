import { CronExpressionParser } from 'cron-parser'
import { GatewayError, validateTimezone } from './index'

export interface CronValidationIssue {
  readonly code: 'INVALID_CRON_EXPRESSION' | 'INVALID_TIMEZONE'
  readonly path: 'cronExpression' | 'timezone'
  readonly message: string
}

export interface CronPreview {
  readonly expression: string
  readonly timezone: string
  readonly nextOccurrences: readonly number[]
  readonly daylightSavingBehavior: {
    readonly springForward: 'advance_to_next_valid_local_time'
    readonly fallBack: 'run_once_at_first_occurrence'
  }
}

const normalizeExpression = (expression: string): string => {
  const normalized = expression.trim().replace(/\s+/g, ' ')
  const fields = normalized.split(' ')

  if (fields.length !== 6) {
    throw new GatewayError(
      'INVALID_CRON_EXPRESSION',
      'Cron expressions must contain exactly 6 fields: second, minute, hour, day of month, month, and day of week.'
    )
  }
  if (fields[0] !== '0') {
    throw new GatewayError(
      'INVALID_CRON_EXPRESSION',
      'Cron schedules use minute precision, so the seconds field must be 0.'
    )
  }
  return normalized
}

export function validateCronExpression(expression: string, timezone: string): string {
  const normalized = normalizeExpression(expression)
  const validatedTimezone = validateTimezone(timezone)

  try {
    CronExpressionParser.parse(normalized, {
      currentDate: new Date(0),
      strict: true,
      tz: validatedTimezone
    })
  } catch (error) {
    throw new GatewayError(
      'INVALID_CRON_EXPRESSION',
      error instanceof Error ? `Invalid cron expression: ${error.message}` : 'The cron expression is invalid.'
    )
  }
  return normalized
}

export function computeCronNextRun(
  expression: string,
  timezone: string,
  after: number
): number {
  if (!Number.isFinite(after)) {
    throw new GatewayError('INVALID_CRON_BOUNDARY', 'The cron calculation boundary is invalid.')
  }

  const normalized = validateCronExpression(expression, timezone)
  try {
    return CronExpressionParser.parse(normalized, {
      currentDate: new Date(after),
      strict: true,
      tz: validateTimezone(timezone)
    }).next().toDate().getTime()
  } catch (error) {
    throw new GatewayError(
      'CRON_NEXT_OCCURRENCE_UNAVAILABLE',
      error instanceof Error ? `A future cron occurrence could not be calculated: ${error.message}` : 'A future cron occurrence could not be calculated.'
    )
  }
}

export function previewCronSchedule(
  expression: string,
  timezone: string,
  after: number,
  count = 5
): CronPreview {
  if (!Number.isSafeInteger(count) || count < 1 || count > 10) {
    throw new GatewayError('INVALID_CRON_PREVIEW_COUNT', 'Cron previews must contain between 1 and 10 occurrences.')
  }

  const normalized = validateCronExpression(expression, timezone)
  const validatedTimezone = validateTimezone(timezone)
  const parser = CronExpressionParser.parse(normalized, {
    currentDate: new Date(after),
    strict: true,
    tz: validatedTimezone
  })
  const nextOccurrences: number[] = []
  for (let index = 0; index < count; index += 1) {
    nextOccurrences.push(parser.next().toDate().getTime())
  }

  return {
    expression: normalized,
    timezone: validatedTimezone,
    nextOccurrences,
    daylightSavingBehavior: {
      springForward: 'advance_to_next_valid_local_time',
      fallBack: 'run_once_at_first_occurrence'
    }
  }
}

export function cronValidationIssue(error: unknown): CronValidationIssue {
  if (error instanceof GatewayError && error.code === 'INVALID_TIMEZONE') {
    return { code: 'INVALID_TIMEZONE', path: 'timezone', message: error.message }
  }
  return {
    code: 'INVALID_CRON_EXPRESSION',
    path: 'cronExpression',
    message: error instanceof Error ? error.message : 'The cron expression is invalid.'
  }
}
