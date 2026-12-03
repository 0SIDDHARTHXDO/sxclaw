/**
 * Visual element detector (Phase 7). Runs the publicly available
 * OmniParser icon_detect YOLOv8 model (onnx-community/OmniParser-icon_detect,
 * AGPL-3.0 — see assets/icon-detect/LICENSE) via onnxruntime-node to find
 * interactive UI regions in a screenshot without any UIA support.
 *
 * Honest limits, by design:
 * - This detector finds REGIONS; it does not caption them. Captions for
 *   visual-only elements must come from OCR/UIA, never invented here.
 * - The model file is optional at runtime: if it or onnxruntime-node is
 *   missing, `detect` returns a structured unavailable result. No fake data.
 */

import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

export interface VisualDetection {
  readonly rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  readonly score: number
}

export type DetectOutcome =
  | { readonly ok: true; readonly detections: readonly VisualDetection[]; readonly inferenceMs: number }
  | { readonly ok: false; readonly code: 'MODEL_MISSING' | 'RUNTIME_MISSING' | 'DECODE_FAILED' | 'INFER_FAILED'; readonly message: string }

export interface IconDetectorOptions {
  readonly modelPath?: string
  readonly scoreThreshold?: number
  readonly iouThreshold?: number
  readonly maxDetections?: number
  readonly inputSize?: number
}

const DEFAULTS = {
  scoreThreshold: 0.35,
  iouThreshold: 0.45,
  maxDetections: 60,
  inputSize: 640
}

export class IconDetector {
  #session: unknown = null
  #loading: Promise<{ ok: true } | { ok: false; code: 'MODEL_MISSING' | 'RUNTIME_MISSING'; message: string }> | null = null
  readonly #options: Omit<Required<IconDetectorOptions>, 'modelPath'> & { readonly modelPath: string | undefined }

  constructor(options: IconDetectorOptions = {}) {
    this.#options = {
      modelPath: options.modelPath ?? defaultModelPath(),
      scoreThreshold: options.scoreThreshold ?? DEFAULTS.scoreThreshold,
      iouThreshold: options.iouThreshold ?? DEFAULTS.iouThreshold,
      maxDetections: options.maxDetections ?? DEFAULTS.maxDetections,
      inputSize: options.inputSize ?? DEFAULTS.inputSize
    }
  }

  get isLoaded(): boolean {
    return this.#session !== null
  }

  async #ensureSession(): Promise<{ ok: true } | { ok: false; code: 'MODEL_MISSING' | 'RUNTIME_MISSING'; message: string }> {
    if (this.#session !== null) return { ok: true }
    if (this.#loading !== null) return this.#loading
    this.#loading = (async () => {
      let ort: typeof import('onnxruntime-node')
      try {
        ort = await import('onnxruntime-node')
      } catch {
        return { ok: false as const, code: 'RUNTIME_MISSING' as const, message: 'onnxruntime-node is not installed.' }
      }
      const { existsSync } = await import('node:fs')
      if (this.#options.modelPath === undefined || !existsSync(this.#options.modelPath)) {
        return { ok: false as const, code: 'MODEL_MISSING' as const, message: 'Detector model file is not present (assets/icon-detect/model.onnx).' }
      }
      try {
        this.#session = await ort.InferenceSession.create(this.#options.modelPath, { executionProviders: ['cpu'] })
        return { ok: true as const }
      } catch (caught) {
        this.#session = null
        return { ok: false as const, code: 'MODEL_MISSING' as const, message: caught instanceof Error ? caught.message : 'Failed to create inference session.' }
      }
    })()
    const result = await this.#loading
    this.#loading = null
    return result
  }

  /** Detect interactive regions in a PNG screenshot buffer. */
  async detect(png: Buffer, sourceWidth: number, sourceHeight: number): Promise<DetectOutcome> {
    const ready = await this.#ensureSession()
    if (!ready.ok) return { ok: false, code: ready.code, message: ready.message }

    const rgba = decodePng(png)
    if (rgba === null) {
      return { ok: false, code: 'DECODE_FAILED', message: 'Screenshot could not be decoded as PNG.' }
    }
    const { data: input, scale, padX, padY } = letterbox(rgba, sourceWidth, sourceHeight, this.#options.inputSize)

    try {
      const ort = await import('onnxruntime-node')
      const session = this.#session as import('onnxruntime-node').InferenceSession
      const inputName = session.inputNames[0] ?? 'images'
      const tensor = new ort.Tensor('float32', input, [1, 3, this.#options.inputSize, this.#options.inputSize])
      const startedAt = Date.now()
      const outputs = await session.run({ [inputName]: tensor })
      const inferenceMs = Date.now() - startedAt
      const outputName = session.outputNames[0] ?? 'output0'
      const raw = outputs[outputName]
      if (raw === undefined) {
        return { ok: false, code: 'INFER_FAILED', message: 'Model produced no output.' }
      }
      const detections = postprocess(
        raw.data as Float32Array,
        raw.dims,
        this.#options.scoreThreshold,
        this.#options.iouThreshold,
        this.#options.maxDetections,
        this.#options.inputSize,
        scale,
        padX,
        padY,
        sourceWidth,
        sourceHeight
      )
      return { ok: true, detections, inferenceMs }
    } catch (caught) {
      return { ok: false, code: 'INFER_FAILED', message: caught instanceof Error ? caught.message : 'Inference failed.' }
    }
  }
}

function defaultModelPath(): string | undefined {
  try {
    // Resolved relative to this module: packages/computer-use/src → assets
    return fileURLToPath(new URL('../assets/icon-detect/model.onnx', import.meta.url))
  } catch {
    return undefined
  }
}

const nodeRequire = createRequire(import.meta.url)

interface DecodedImage {
  readonly width: number
  readonly height: number
  readonly rgba: Uint8Array
}

function decodePng(png: Buffer): DecodedImage | null {
  try {
    const { PNG } = nodeRequire('pngjs') as {
      PNG: { sync: { read: (buffer: Buffer) => { width: number; height: number; data: Uint8Array } } }
    }
    const image = PNG.sync.read(png)
    return { width: image.width, height: image.height, rgba: new Uint8Array(image.data) }
  } catch {
    return null
  }
}

/**
 * Letterbox to inputSize×inputSize preserving aspect ratio; returns scale and
 * padding so boxes can be mapped back to source coordinates.
 */
function letterbox(
  image: DecodedImage,
  sourceWidth: number,
  sourceHeight: number,
  inputSize: number
): { readonly data: Float32Array; readonly scale: number; readonly padX: number; readonly padY: number } {
  const scale = Math.min(inputSize / sourceWidth, inputSize / sourceHeight)
  const resizedW = Math.max(1, Math.round(sourceWidth * scale))
  const resizedH = Math.max(1, Math.round(sourceHeight * scale))
  const padX = Math.floor((inputSize - resizedW) / 2)
  const padY = Math.floor((inputSize - resizedH) / 2)
  const data = new Float32Array(3 * inputSize * inputSize)

  // Bilinear-ish box sampling resize (nearest is sufficient for detection).
  for (let y = 0; y < resizedH; y++) {
    const srcY = Math.min(sourceHeight - 1, Math.floor(y / scale))
    for (let x = 0; x < resizedW; x++) {
      const srcX = Math.min(sourceWidth - 1, Math.floor(x / scale))
      const srcIndex = (srcY * sourceWidth + srcX) * 4
      const r = image.rgba[srcIndex] ?? 0
      const g = image.rgba[srcIndex + 1] ?? 0
      const b = image.rgba[srcIndex + 2] ?? 0
      const dstIndex = (y + padY) * inputSize + (x + padX)
      // CHW layout, rescale 0-255 → 0-1 (preprocessor_config.json rescale_factor)
      data[dstIndex] = r / 255
      data[inputSize * inputSize + dstIndex] = g / 255
      data[2 * inputSize * inputSize + dstIndex] = b / 255
    }
  }
  return { data, scale, padX, padY }
}

/**
 * YOLOv8 postprocess. Raw output is [1, 5, N] (cx, cy, w, h, score for the
 * single "icon" class) or already transposed [1, N, 5]; handle both.
 */
function postprocess(
  raw: Float32Array,
  dims: readonly number[],
  scoreThreshold: number,
  iouThreshold: number,
  maxDetections: number,
  inputSize: number,
  scale: number,
  padX: number,
  padY: number,
  sourceWidth: number,
  sourceHeight: number
): readonly VisualDetection[] {
  // The supported model has one class: four coordinates plus score.
  const channelMajor = dims[1] === 5
  const valuesPerBox = 5
  const boxCount = (channelMajor ? dims[2] : dims[1]) ?? 0
  if (dims.length !== 3 || dims[0] !== 1 || (!channelMajor && dims[2] !== 5) ||
      !Number.isSafeInteger(boxCount) || boxCount <= 0 || raw.length !== 5 * boxCount) {
    throw new Error('Unsupported detector output shape.')
  }
  const stride = boxCount
  const candidates: { x: number; y: number; w: number; h: number; score: number }[] = []

  for (let index = 0; index < boxCount; index++) {
    const cx = channelMajor ? (raw[0 * stride + index] ?? 0) : (raw[index * valuesPerBox + 0] ?? 0)
    const cy = channelMajor ? (raw[1 * stride + index] ?? 0) : (raw[index * valuesPerBox + 1] ?? 0)
    const w = channelMajor ? (raw[2 * stride + index] ?? 0) : (raw[index * valuesPerBox + 2] ?? 0)
    const h = channelMajor ? (raw[3 * stride + index] ?? 0) : (raw[index * valuesPerBox + 3] ?? 0)
    // score may be at channel 4 (single class) or max of class channels 4..(valuesPerBox-1)
    let score = 0
    if (channelMajor) {
      for (let channel = 4; channel < valuesPerBox; channel++) {
        score = Math.max(score, raw[channel * stride + index] ?? 0)
      }
    } else {
      for (let channel = 4; channel < valuesPerBox; channel++) {
        score = Math.max(score, raw[index * valuesPerBox + channel] ?? 0)
      }
    }
    if (score < scoreThreshold) continue
    candidates.push({ x: cx, y: cy, w, h, score })
  }

  candidates.sort((left, right) => right.score - left.score)
  const kept: typeof candidates = []
  for (const candidate of candidates) {
    if (kept.length >= maxDetections) break
    let overlaps = false
    for (const chosen of kept) {
      if (iou(candidate, chosen) > iouThreshold) {
        overlaps = true
        break
      }
    }
    if (!overlaps) kept.push(candidate)
  }

  return kept.map((box) => {
    // letterbox inverse: subtract padding, divide by scale
    const x1 = Math.max(0, Math.round((box.x - box.w / 2 - padX) / scale))
    const y1 = Math.max(0, Math.round((box.y - box.h / 2 - padY) / scale))
    const x2 = Math.min(sourceWidth, Math.round((box.x + box.w / 2 - padX) / scale))
    const y2 = Math.min(sourceHeight, Math.round((box.y + box.h / 2 - padY) / scale))
    return {
      rect: { x: x1, y: y1, width: Math.max(1, x2 - x1), height: Math.max(1, y2 - y1) },
      score: Number(box.score.toFixed(3))
    }
  })
}

function iou(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): number {
  const ax1 = a.x - a.w / 2
  const ay1 = a.y - a.h / 2
  const ax2 = a.x + a.w / 2
  const ay2 = a.y + a.h / 2
  const bx1 = b.x - b.w / 2
  const by1 = b.y - b.h / 2
  const bx2 = b.x + b.w / 2
  const by2 = b.y + b.h / 2
  const interX = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1))
  const interY = Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1))
  const inter = interX * interY
  const areaA = a.w * a.h
  const areaB = b.w * b.h
  const union = areaA + areaB - inter
  return union <= 0 ? 0 : inter / union
}
