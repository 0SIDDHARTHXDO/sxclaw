import { chromium, expect, test } from 'playwright/test'
import { PNG } from 'pngjs'
import { perimeterHtml, perimeterScript } from '../../apps/desktop/src/main/operator-perimeter'
import { operatorPalettes } from '../../apps/desktop/src/main/operator-palette'

test('desktop outline paints exactly the perimeter pixel at different display scales', async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    for (const scale of [1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
      const page = await browser.newPage({
        viewport: {width: 400, height: 300}, deviceScaleFactor: scale, reducedMotion: 'reduce'
      })
      await page.setContent(perimeterHtml)
      await page.evaluate(perimeterScript)
      const frame = PNG.sync.read(await page.screenshot({omitBackground:true}))
      expect(frame.width).toBe(400 * scale)
      let missed = 0, interior = 0
      for (let y = 0; y < frame.height; y++) {
        for (let x = 0; x < frame.width; x++) {
          const offset = 4 * (y * frame.width + x)
          if (x === 0 || y === 0 || x === frame.width - 1 || y === frame.height - 1) {
            if (frame.data[offset] !== 255 || frame.data[offset + 1] !== 70 ||
              frame.data[offset + 2] !== 82 || frame.data[offset + 3] !== 255) missed++
          } else if (frame.data[offset + 3] !== 0) interior++
        }
      }
      expect({scale,missed,interior}).toEqual({scale,missed:0,interior:0})
      // Live mode reuses the same canvas without a resize or pause between tasks.
      for (const palette of operatorPalettes) {
        const pixels = await page.evaluate(async (name) => {
          document.body.dataset.palette = name
          await new Promise(requestAnimationFrame)
          const canvas = document.querySelector('canvas')!
          const ctx = canvas.getContext('2d')!
          return [[0,0],[canvas.width - 1,canvas.height - 1],[1,1]].map(([x,y]) =>
            Array.from(ctx.getImageData(x!, y!, 1, 1).data))
        }, palette.name)
        const rgba = [...Buffer.from(palette.accent.slice(1), 'hex'), 255]
        expect(pixels).toEqual([rgba, rgba, [0, 0, 0, 0]])
      }
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
      await page.evaluate(() => document.body.classList.add('pulse'))
      expect(await page.evaluate(() => getComputedStyle(document.body).animationName)).toBe('soft')
      await page.emulateMedia({reducedMotion:'no-preference'})
      const alphas = await page.evaluate(() => {
        const animation = document.body.getAnimations()[0]!
        animation.pause()
        return [0,1200,2400].map(ms => {
          animation.currentTime = ms
          return Number(getComputedStyle(document.body).opacity)
        })
      })
      expect(alphas).toEqual([.98,.44,.98])
      await page.evaluate(() => document.body.classList.add('paused'))
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
      expect(await page.evaluate(() => Array.from(document.querySelector('canvas')!.getContext('2d')!.getImageData(0,0,1,1).data))).toEqual([255,181,71,255])
      await page.close()
    }
  } finally {
    await browser.close()
  }
})
