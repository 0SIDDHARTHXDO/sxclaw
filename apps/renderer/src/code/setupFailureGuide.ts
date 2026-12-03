/**
 * Plain-language "what to do now" steps for a FAILED setup entry (rc43).
 *
 * The user's report: a download half-succeeded, the panel showed "failed", and
 * nothing told them what to do next. Each guide is derived from the REAL error
 * message the main process reported — pattern-matched on its stable parts (error
 * codes, errno strings) — and every guide ends with the same honest close: retry
 * from the app; if it still fails, the message carries the underlying output.
 */

export interface SetupFailureGuide {
  readonly heading: string
  readonly steps: readonly string[]
}

export function setupFailureGuide(message: string): SetupFailureGuide | null {
  const text = message.toLowerCase()
  const at = (patterns: readonly RegExp[]): boolean => patterns.some((pattern) => pattern.test(text))

  if (at([/ebusy/, /eperm\b/, /resource busy or locked/, /file_locked/])) {
    return {
      heading: 'A file was locked while the tool was being written',
      steps: [
        'Close other apps that may be using this folder (editors, terminals, antivirus scans).',
        'Press "Review again / retry" below — the retry re-uses what already downloaded.',
        'If it fails again, restart SXCLAW once; Windows releases the lock on restart.'
      ]
    }
  }
  if (at([/did not pass its version probe/, /version probe/])) {
    return {
      heading: 'The tool downloaded, but its first check did not pass',
      steps: [
        'This is usually a first-run hiccup (antivirus or a cold start), not a broken download.',
        'Press "Review again / retry" below — the retry re-checks the already-installed files.',
        'Still failing? The tool output in the error message above names the real cause; run its suggested step, then retry here.'
      ]
    }
  }
  if (at([/checksum/, /verification failed/])) {
    return {
      heading: 'The downloaded file did not match the publisher checksum',
      steps: [
        'The file was deleted automatically — nothing corrupted was kept or run.',
        'Retry the download; a bad network hop is the usual cause.',
        'Repeated failures? Check your network or VPN, then retry from the app.'
      ]
    }
  }
  if (at([/download failed/, /network/, /enotfound/, /econn/, /etimedout/, /rate limit/])) {
    return {
      heading: 'The download could not reach the publisher',
      steps: [
        'Check that the internet connection is working and no VPN/proxy is blocking the host.',
        'Press "Review again / retry" below — completed bytes are reused where the publisher allows it.',
        'Corporate network? Ask IT to allow the "Source" address shown on this row.'
      ]
    }
  }
  if (at([/disk|enospc|not enough space/])) {
    return {
      heading: 'There was not enough disk space',
      steps: [
        'Free space on the drive shown in "Destination" above.',
        'Press "Review again / retry" below once space is free.'
      ]
    }
  }
  if (at([/licence/, /license/])) {
    return {
      heading: 'A licence step was not completed',
      steps: [
        'Tick the licence checkbox on this row (the label links to the exact terms).',
        'For Android SDK packages, accept them through the app\'s reviewed sdkmanager flow — the setup plan never accepts them silently.'
      ]
    }
  }
  if (at([/consent/, /grant/, /cancelled/])) {
    return {
      heading: 'The step was cancelled before it finished',
      steps: [
        'Nothing partial is kept in a broken state; the project is unchanged.',
        'Select the entry again and press "Approve selected tools" to run it.'
      ]
    }
  }
  return {
    heading: 'This step failed',
    steps: [
      'Read the message above — it carries the tool\'s own output.',
      'Press "Review again / retry" below; already-ready dependencies are reused, not re-downloaded.',
      'If the same step keeps failing, restart SXCLAW and retry once before digging deeper.'
    ]
  }
}
