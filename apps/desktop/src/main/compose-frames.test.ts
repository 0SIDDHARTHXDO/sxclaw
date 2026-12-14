import { expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { composeFrames } from './compose-frames'

it('isolates Gradle frames by variant, skips stale results and pairs each image by its full path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-frame-'))
  const folder = join(root, 'app')
  const dest = join(folder,'build/outputs/screenshotTest-results/preview/debug/rendered/order')
  const reference = join(folder, 'src/screenshotTestDebug/reference/order')
  try {
    await mkdir(dest,{recursive:true})
    await mkdir(reference,{recursive:true})
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR3sAAAAASUVORK5CYII='
    await writeFile(join(dest,'Sample.png'),Buffer.from(png,'base64'))
    await writeFile(join(dest,'Invalid.png'),'not a screenshot')
    await copyFile(join(dest,'Sample.png'),join(reference,'Sample.png'))
    const later = Date.now() + 60000
    expect(await composeFrames(root,folder,'debug',later,false)).toEqual([])
    expect(await composeFrames(root,folder,'debug',later,true)).toEqual([{name:'order/Sample.png',png,reference:png}])
    expect(await composeFrames(root,folder,'release',0,true)).toEqual([])
    expect(await composeFrames(root,folder,'../debug',0,true)).toEqual([])
  } finally { await rm(root,{recursive:true,force:true}) }
})
