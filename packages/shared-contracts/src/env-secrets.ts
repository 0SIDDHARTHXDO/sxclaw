/**
 * The provider-credential rule, in ONE place.
 *
 * SXCLAW runs child processes for the terminal, the task runner, Git, the language
 * servers and the agent's own tools. None of them may see the user's BYOK material:
 * a project script, a test runner or a language server must not be able to read
 * `OPENAI_API_KEY` out of its own environment and post it somewhere.
 *
 * This rule used to live as three separate copies of the same regular expression:
 *
 *   - `apps/desktop/src/main/process-utils.ts`   (the desktop spawn helper)
 *   - `packages/environment/src/composer.ts`      (the Env Composer)
 *   - `packages/environment/src/probe-engine.ts`  (the toolchain probe)
 *
 * They were byte-identical, and identical copies are exactly how they drift apart.
 * `packages/shared-contracts` is the only package that all of them — and the
 * renderer — may import, so the pattern lives here and is imported everywhere else.
 *
 * Two things this file deliberately does NOT do:
 *
 *   1. It does not use `NodeJS.ProcessEnv`. This package has no Node types, so the
 *      helpers speak in `Record<string, string>` — the shape a child env actually
 *      is, and the shape the renderer can hold.
 *   2. It does not decide WHAT to inherit. It only decides which keys are secret.
 *      The composer's allowlist/denylist layering lives with the composer.
 */

/**
 * Provider-key-shaped variable names.
 *
 * The match is anchored at the START of the name and is case-insensitive, so
 * `OPENAI_API_KEY`, `openai_api_key` and `OpenAI_Org_Id` all match, while a
 * variable that merely CONTAINS one of these words — `MY_OPENAI_KEY`,
 * `PREFIX_ANTHROPIC`, `X_AWS_ROLE` — does not. That anchoring is deliberate: it
 * catches the real credential names without eating a user's own unrelated
 * variables.
 *
 * `OPENASSIST` is in the list because SXCLAW's own internal variables
 * (`OPENASSIST_*`) carry session material that a child process has no business
 * reading.
 */
export const SENSITIVE_ENV_KEY_PATTERN =
  /^(OPENAI|ANTHROPIC|GOOGLE_API|GEMINI|OPENROUTER|GROQ|MISTRAL|DEEPSEEK|TOGETHER|COHERE|XAI|HF_|HUGGINGFACE|AWS_|AZURE_|GITHUB_TOKEN|GH_TOKEN|NPM_TOKEN|OPENASSIST)/i

/** Whether a variable name looks like a provider credential. */
export const isSensitiveEnvKey = (key: string): boolean => SENSITIVE_ENV_KEY_PATTERN.test(key)

/**
 * The environment a child process may see: every entry except the provider
 * credentials.
 *
 * `undefined` values are dropped (they are not variables), and empty strings are
 * KEPT (an empty variable is a deliberate setting, not an absent one). The input
 * is never mutated.
 */
export const stripSensitiveEnvKeys = (
  env: Readonly<Record<string, string | undefined>>
): Record<string, string> => {
  const cleaned: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue
    if (isSensitiveEnvKey(key)) continue
    cleaned[key] = value
  }
  return cleaned
}

/**
 * The sensitive keys in an environment, BY NAME.
 *
 * This is for reporting, not for scrubbing: the Environment panel lists the
 * credentials that were withheld so the user can see that a key was excluded
 * rather than silently gone. The VALUES are never returned — this function
 * returns names only, so it is safe to log.
 */
export const listSensitiveEnvKeys = (
  env: Readonly<Record<string, string | undefined>>
): readonly string[] =>
  Object.keys(env).filter((key) => isSensitiveEnvKey(key)).sort()
