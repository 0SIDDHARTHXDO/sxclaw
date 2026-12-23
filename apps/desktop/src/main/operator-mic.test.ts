import { execFileSync } from 'node:child_process'
import { expect, it, vi } from 'vitest'
import { LocalOperatorSpeech } from './operator-mic'
import { commandMaxBytes } from '@openassist/shared-contracts'

const input = { language: 'en-IN', pcm: 'AAA=' }

it('passes the locale and PCM only and blocks paths, odd samples, invalid locales and excess input', async () => {
  const run = vi.fn().mockResolvedValue({ ok: true, text: 'Open Notepad', confidence: 0.96 })
  const speech = new LocalOperatorSpeech(run)
  for (const invalid of [
    { ...input, path: 'D:\\audio.wav' },
    { ...input, pcm: 'AAAA' },
    { ...input, pcm: 'AAAA\n' },
    { ...input, language: 'en-US\nlist' },
    { ...input, pcm: Buffer.alloc(commandMaxBytes + 2).toString('base64') }
  ])
    expect(await speech.transcribe(invalid)).toEqual({ ok: false, code: 'invalid' })
  expect(run).not.toHaveBeenCalled()
  expect(await speech.transcribe(input)).toEqual({ ok: true, text: 'Open Notepad', confidence: 0.96 })
  expect(run).toHaveBeenCalledWith('en-IN\nAAA=')
})

it('allows only one transcription and rejects invalid responses without echoing intermediate output', async () => {
  const run = vi
    .fn()
    .mockRejectedValueOnce(new Error('private audio'))
    .mockResolvedValue({ ok: true, text: 'secret', confidence: 8 })
  const speech = new LocalOperatorSpeech(run)
  const first = speech.transcribe(input)
  expect(await speech.transcribe(input)).toMatchObject({ code: 'busy' })
  expect(await first).toMatchObject({ code: 'unavailable' })
  expect(await speech.transcribe(input)).toEqual({ ok: false, code: 'unavailable' })
  expect(run).toHaveBeenCalledTimes(2)
})

it('deduplicates language queries without exposing raw system output', async () => {
  const run = vi.fn().mockResolvedValueOnce(['en-IN', 'en-US']).mockResolvedValueOnce(['test'])
  const speech = new LocalOperatorSpeech(run)
  expect(await Promise.all([speech.languages(), speech.languages()])).toEqual([
    ['en-IN', 'en-US'],
    ['en-IN', 'en-US']
  ])
  expect(run).toHaveBeenCalledTimes(1)
  expect(await speech.languages()).toEqual([])
})

it.runIf(process.platform === 'win32' && process.env.SXCLAW_MIC_QA === '1')(
  'transcribes a synthetic spoken sentence on Windows offline with no microphone',
  async () => {
    const speech = new LocalOperatorSpeech()
    expect(await speech.languages()).toContain('en-US')
    const pcm = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        String.raw`
    $ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.Speech
    $stream=[IO.MemoryStream]::new()
    $voice=[System.Speech.Synthesis.SpeechSynthesizer]::new()
    try {
      $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
      $voice.SetOutputToAudioStream($stream,$format)
      $voice.Speak('Please open the browser and check the weather today.')
      $voice.SetOutputToNull()
      $stream.Write([byte[]]::new(32000),0,32000)
      [Console]::Out.WriteLine([Convert]::ToBase64String($stream.ToArray()))
    } finally { $voice.Dispose(); $stream.Dispose() }
  `
      ],
      { encoding: 'ascii', windowsHide: true, timeout: 15000 }
    ).trim()
    const result = await speech.transcribe({ language: 'en-US', pcm })
    expect(result).toMatchObject({ ok: true })
    if (result.ok) expect(result.text).toMatch(/browser|weather/i)
  },
  45_000
)
