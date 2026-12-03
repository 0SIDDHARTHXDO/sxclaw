// Field accessibility model (PRD 13.4). Pure wiring for label/helper/error so the
// aria relationships are computed once and tested. A field owns up to three satellite
// nodes — a label, a helper line, and an error line — and the input must point at the
// visible ones via aria-labelledby / aria-describedby, and set aria-invalid when an
// error is shown. Error text replaces helper text (both never show at once, 13.4).

export interface FieldParts {
  base: string
  hasLabel: boolean
  /** Helper text, shown only when there is no error. */
  helper?: string | undefined
  error?: string | undefined
}

export interface FieldAria {
  inputId: string
  labelId: string | undefined
  helperId: string | undefined
  errorId: string | undefined
  /** The value for aria-describedby, or undefined when nothing describes the input. */
  describedBy: string | undefined
  /** True when an error is shown (drives aria-invalid). */
  invalid: boolean
  /** The message actually rendered under the field (error wins over helper). */
  message: string | undefined
  messageKind: 'error' | 'helper' | 'none'
}

export function fieldAria({ base, hasLabel, helper, error }: FieldParts): FieldAria {
  const hasError = typeof error === 'string' && error.length > 0
  const hasHelper = !hasError && typeof helper === 'string' && helper.length > 0
  const labelId = hasLabel ? `${base}-label` : undefined
  const helperId = hasHelper ? `${base}-helper` : undefined
  const errorId = hasError ? `${base}-error` : undefined
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined
  return {
    inputId: `${base}-input`,
    labelId,
    helperId,
    errorId,
    describedBy,
    invalid: hasError,
    message: hasError ? error : hasHelper ? helper : undefined,
    messageKind: hasError ? 'error' : hasHelper ? 'helper' : 'none',
  }
}
