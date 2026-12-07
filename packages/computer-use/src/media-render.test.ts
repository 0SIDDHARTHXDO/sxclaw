import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { renderEdl, probeMedia } from './media'

it.skipIf(process.env.SXCLAW_TEST_FFMPEG !== '1')('cuts and joins a silent screen clip with audio footage of a different size', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sxclaw video edit '))
  try {
    const silent = join(dir,'screen capture.mp4')
    const voiced = join(dir,'camera sample.mp4')
    const out = join(dir,'review cut.mp4')
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=red:s=160x90:r=24:d=2','-y',silent])
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=320x180:r=24:d=2','-f','lavfi','-i','sine=frequency=440:duration=2','-shortest','-y',voiced])
    const result = await renderEdl([{input:silent,startSec:.5,endSec:1.25},{input:voiced,startSec:1,endSec:1.5}],out)
    expect(result.ok,result.note).toBe(true)
    const actual = await probeMedia(out)
    expect(actual.hasAudio && actual.hasVideo).toBe(true)
    expect(actual.durationSec!).toBeCloseTo(1.25,1)
    const firstPixel = (time:string) => [...execFileSync('ffmpeg',['-v','error','-ss',time,'-i',out,'-vf','scale=1:1','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'])]
    expect(firstPixel('0.25')[0]).toBeGreaterThan(200)
    expect(firstPixel('1.0')[2]).toBeGreaterThan(200)
  } finally {await rm(dir,{recursive:true,force:true})}
},45000)
