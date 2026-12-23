/** Local data checks. No expressions, scripts or model-supplied formulas are executed. */
export const operations = [
  'sum',
  'mean',
  'product',
  'percent_change',
  'min',
  'max',
  'median',
  'range',
  'count',
  'population_stddev',
  'summary'
] as const
export type NumericOperation = (typeof operations)[number]

function numbers(values: unknown): number[] {
  if (
    !Array.isArray(values) ||
    values.length === 0 ||
    values.length > 500 ||
    !Array.from(values).every((value) => typeof value === 'number' && Number.isFinite(value))
  ) {
    throw new Error('Supply 1 to 500 finite numbers.')
  }
  return values
}

// Pair large and small terms without discarding the low-order correction.
function sum(values: number[]): number {
  let total = 0,
    correction = 0
  for (const x of values) {
    const next = total + x
    correction += Math.abs(total) >= Math.abs(x) ? total - next + x : x - next + total
    total = next
  }
  return total + correction
}

export function calculate(operation: unknown, input: unknown): number {
  const values = numbers(input)
  let answer: number
  switch (operation) {
    case 'sum':
      answer = sum(values)
      break
    case 'mean': {
      const total = sum(values)
      answer = Number.isFinite(total) ? total / values.length : sum(values.map((x) => x / values.length))
      break
    }
    case 'count':
      return values.length
    case 'min':
      return Math.min(...values)
    case 'max':
      return Math.max(...values)
    case 'range':
      answer = Math.max(...values) - Math.min(...values)
      break
    case 'median': {
      const sorted = [...values].sort((a, b) => a - b)
      const mid = Math.floor(sorted.length / 2)
      answer = sorted.length % 2 ? sorted[mid]! : calculate('mean', [sorted[mid - 1]!, sorted[mid]!])
      break
    }
    case 'population_stddev': {
      const scale = Math.max(...values.map(Math.abs))
      if (!scale) return 0
      const scaled = values.map((x) => x / scale)
      const mean = calculate('mean', scaled)
      answer =
        Math.sqrt(
          calculate(
            'mean',
            scaled.map((x) => (x - mean) ** 2)
          )
        ) * scale
      break
    }
    case 'product':
      answer = values.reduce((product, value) => product * value, 1)
      break
    case 'percent_change':
      if (values.length !== 2 || values[0] === 0)
        throw new Error('Supply an original nonzero value and a final value.')
      answer = ((values[1]! - values[0]!) / values[0]!) * 100
      break
    default:
      throw new Error('Choose a supported numeric operation.')
  }
  if (!Number.isFinite(answer)) throw new Error('The result exceeds the supported numeric range.')
  return answer
}

export function numericReport(operation: unknown, input: unknown): Record<string, number> {
  if (operation !== 'summary') return { result: calculate(operation, input) }
  const values = numbers(input)
  return Object.fromEntries(
    ['count', 'sum', 'min', 'max', 'range', 'median', 'mean', 'population_stddev'].map((key) => [
      key,
      calculate(key, values)
    ])
  )
}
