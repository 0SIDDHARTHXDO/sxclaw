import { z } from 'zod'

// Only 16 kHz mono PCM16 crosses this bridge, never file paths or commands.
export const commandSampleRate = 16_000
export const commandMaxSeconds = 24
export const commandMaxBytes = commandMaxSeconds * commandSampleRate * 2
export const micLanguageSchema = z.enum(['en-IN', 'hi-IN', 'en-US', 'en-GB'])
export type MicLanguage = z.infer<typeof micLanguageSchema>
export const micLanguagesSchema = z.array(micLanguageSchema).max(micLanguageSchema.options.length)
export const micInputSchema = z
  .object({
    language: micLanguageSchema,
    pcm: z
      .string()
      .min(4)
      .max(4 * Math.ceil(commandMaxBytes / 3))
      .refine((value) => value.length % 4 === 0 && /^[a-z0-9+/]+={0,2}$/i.test(value))
  })
  .strict()
export const micResultSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      text: z.string().trim().min(1).max(4_000),
      confidence: z.number().min(0).max(1)
    })
    .strict(),
  z
    .object({ ok: z.literal(false), code: z.enum(['busy', 'invalid', 'no-speech', 'language', 'unavailable']) })
    .strict()
])
export type MicInput = z.infer<typeof micInputSchema>
export type MicResult = z.infer<typeof micResultSchema>
export interface OperatorMicApi {
  languages(): Promise<MicLanguage[]>
  transcribe(input: MicInput): Promise<MicResult>
}
