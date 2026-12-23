import { commandMaxBytes, commandSampleRate, commandMaxSeconds } from '@openassist/shared-contracts'

export type Clip = { pcm: string; truncated: boolean }

// End a phrase after sustained silence. A full buffer is always review-only.
export class PhraseBuffer {
  private samples = new Int16Array(commandMaxBytes / 2)
  private used = 0
  private lastVoice = 0
  private voiced = 0

  get hasVoice() {
    return this.voiced >= commandSampleRate * 0.12
  }

  push(input: Float32Array): boolean {
    let energy = 0
    const count = Math.min(input.length, this.samples.length - this.used)
    for (let i = 0; i < count; i++) {
      const value = Math.max(-1, Math.min(1, input[i]!))
      energy += value * value
      this.samples[this.used++] = Math.round(value * (value < 0 ? 32768 : 32767))
    }
    if (energy > count * 0.000064) {
      this.lastVoice = this.used
      this.voiced += count
    }
    return (
      this.used === this.samples.length ||
      (this.voiced >= commandSampleRate * 0.12 && this.used - this.lastVoice >= commandSampleRate * 1.1)
    )
  }

  finish(timeout = false): Clip | null {
    if (!this.voiced) return null
    const bytes = new Uint8Array(this.samples.buffer, 0, this.used * 2)
    let raw = ''
    for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return { pcm: btoa(raw), truncated: timeout || this.used === this.samples.length }
  }
}

export async function recordCommand(
  signal: AbortSignal,
  ready: () => void,
  hearing: () => void
): Promise<Clip | null> {
  signal.throwIfAborted()
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: false
  })
  let context: AudioContext | undefined
  let input: ScriptProcessorNode | undefined
  let timer: number | undefined
  try {
    signal.throwIfAborted()
    if (!document.hasFocus()) throw new Error('Focus the task window and try again.')
    context = new AudioContext({ sampleRate: commandSampleRate })
    if (context.sampleRate !== commandSampleRate)
      throw new Error('Windows voice input needs a 16 kHz audio device.')
    const source = context.createMediaStreamSource(stream)
    input = context.createScriptProcessor(2048, 1, 1)
    const sink = context.createGain()
    sink.gain.value = 0
    source.connect(input).connect(sink).connect(context.destination)
    const data = new PhraseBuffer()
    await context.resume()
    signal.throwIfAborted()
    ready()
    const processor = input
    return await new Promise<Clip | null>((resolve, reject) => {
      const fail = () => reject(new Error('Microphone disconnected.'))
      stream.getAudioTracks()[0]?.addEventListener('ended', fail, { once: true })
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      timer = window.setTimeout(() => resolve(data.finish(true)), commandMaxSeconds * 1000 + 300)
      processor.onaudioprocess = (event) => {
        const voice = data.hasVoice
        const finished = data.push(event.inputBuffer.getChannelData(0))
        if (!voice && data.hasVoice) hearing()
        if (finished) resolve(data.finish())
      }
    })
  } finally {
    window.clearTimeout(timer)
    if (input) {
      input.onaudioprocess = null
      input.disconnect()
    }
    stream.getTracks().forEach((track) => track.stop())
    if (context) void context.close().catch(() => {})
  }
}

// Only exact, standalone commands are controls. Never infer permission from audio.
export function spokenControl(input: string) {
  const text = input
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/, '')
    .replace(/\s+/g, ' ')
  if (/^(?:stop (?:task|session)|(?:task|session) (?:roko|band karo)|रुक जाओ)$/.test(text)) return 'stop'
  if (/^(?:pause task|task pause karo|टास्क रोको)$/.test(text)) return 'pause'
  if (/^(?:resume task|task resume karo|टास्क जारी रखो)$/.test(text)) return 'resume'
  return null
}
