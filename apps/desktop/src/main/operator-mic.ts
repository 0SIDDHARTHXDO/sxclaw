import { spawn } from 'node:child_process'
import { join } from 'node:path'
import {
  commandMaxBytes,
  micInputSchema,
  micLanguagesSchema,
  micResultSchema,
  type MicLanguage,
  type MicResult
} from '@openassist/shared-contracts'

// No access to a recording device in the main process. Run only the installed
// recognizer matching the requested locale on this bounded, in-memory clip.
// Text, language and audio travel over private pipes, never via arguments.
const script = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$available = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
$language = [Console]::In.ReadLine()
if ($language -eq 'list') {
  $cultures = @($available | ForEach-Object { $_.Culture.Name } | Where-Object { $_ -in 'en-IN','hi-IN','en-US','en-GB' } | Select-Object -Unique)
  [Console]::Out.WriteLine((ConvertTo-Json -Compress -InputObject $cultures))
  exit
}
$recognizer = $available | Where-Object { $_.Culture.Name -eq $language } | Select-Object -First 1
if (!$recognizer) { [Console]::Out.WriteLine('{"ok":false,"code":"language"}'); exit }
$clip = [Convert]::FromBase64String([Console]::In.ReadLine())
$stream = [IO.MemoryStream]::new($clip, $false)
$engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($recognizer)
try {
  $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
  $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
  $engine.SetInputToAudioStream($stream, $format)
  $phrases = @()
  $confidence = 1.0
  while ($part = $engine.Recognize()) {
    if ($part.Text) {
      $phrases += $part.Text
      $confidence = [Math]::Min([double]$confidence, [double]$part.Confidence)
    }
  }
  if ($phrases.Count -eq 0) { [Console]::Out.WriteLine('{"ok":false,"code":"no-speech"}') }
  else { [Console]::Out.WriteLine((@{ ok=$true; text=($phrases -join ' '); confidence=$confidence } | ConvertTo-Json -Compress)) }
} finally {
  $engine.Dispose()
  $stream.Dispose()
  [Array]::Clear($clip,0,$clip.Length)
}
`

function localSpeech(payload: string): Promise<unknown> {
  if (process.platform !== 'win32') return Promise.resolve(null)
  return new Promise((resolve) => {
    const shell = join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    )
    const child = spawn(shell, ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 20_000
    })
    let output = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (output.length + chunk.length > 32_768) {
        child.kill()
        return
      }
      output += chunk
    })
    // The child may exit while PCM is queued if a language pack was removed.
    child.stdin.on('error', () => {})
    child.once('error', () => resolve(null))
    child.once('close', (code) => {
      if (code !== 0) return resolve(null)
      try {
        resolve(JSON.parse(output))
      } catch {
        resolve(null)
      }
    })
    child.stdin.end(payload + '\n', 'ascii')
  })
}

export class LocalOperatorSpeech {
  #busy = false
  #inventory: Promise<MicLanguage[]> | undefined
  constructor(private readonly run: (payload: string) => Promise<unknown> = localSpeech) {}

  async languages(): Promise<MicLanguage[]> {
    // Simultaneous windows share one capability check.
    this.#inventory ??= this.run('list')
      .then((result) => micLanguagesSchema.safeParse(result).data ?? [])
      .catch(() => [])
      .finally(() => {
        this.#inventory = undefined
      })
    return this.#inventory
  }

  async transcribe(input: unknown): Promise<MicResult> {
    if (this.#busy) return { ok: false, code: 'busy' }
    const parsed = micInputSchema.safeParse(input)
    if (!parsed.success) return { ok: false, code: 'invalid' }
    const { language, pcm } = parsed.data
    const size = Buffer.byteLength(pcm, 'base64')
    if (!size || size % 2 !== 0 || size > commandMaxBytes) return { ok: false, code: 'invalid' }
    this.#busy = true
    try {
      const value = await this.run(language + '\n' + pcm)
      const result = micResultSchema.safeParse(value)
      return result.success ? result.data : { ok: false, code: 'unavailable' }
    } catch {
      return { ok: false, code: 'unavailable' }
    } finally {
      this.#busy = false
    }
  }
}
