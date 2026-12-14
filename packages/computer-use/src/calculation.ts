/** Numeric checks for the desktop operator. Inputs are data, never executable expressions. */
export function calculate(operation: unknown, values: unknown): number {
  if (!Array.isArray(values) || values.length === 0 || values.length > 500 ||
      !values.every(value => typeof value === 'number' && Number.isFinite(value))) {
    throw new Error('Supply 1 to 500 finite numbers.')
  }
  let answer: number
  switch (operation) {
    case 'sum': answer = values.reduce((sum, value) => sum + value, 0); break
    case 'mean': answer = values.reduce((sum, value) => sum + value / values.length, 0); break
    case 'product': answer = values.reduce((product, value) => product * value, 1); break
    case 'percent_change':
      if (values.length !== 2 || values[0] === 0) throw new Error('Supply an original nonzero value and a final value.')
      answer = ((values[1] - values[0]) / values[0]) * 100
      break
    default: throw new Error('Choose sum, mean, product or percent_change.')
  }
  if (!Number.isFinite(answer)) throw new Error('The result exceeds the supported numeric range.')
  return answer
}
