// The E2E probe and delivery fixtures only use the synchronous RGBA codec.
declare module 'pngjs' {
  export class PNG {
    constructor(options: { width: number; height: number })
    readonly width: number
    readonly height: number
    readonly data: Buffer
    static readonly sync: {
      read(buffer: Buffer): Pick<PNG, 'width' | 'height' | 'data'>
      write(image: PNG): Buffer
    }
  }
}
