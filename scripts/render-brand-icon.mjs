import { chromium } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'

const svg = await readFile('apps/renderer/src/assets/sxclaw.svg', 'utf8')
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
try {
  const page = await browser.newPage()
  const frames = []
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent('<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>' + svg)
    const png = await page.screenshot({ omitBackground: true })
    if (size === 512) await writeFile('build/icon.png', png)
    else frames.push({ size, png })
  }
  const directory = Buffer.alloc(6 + 16 * frames.length)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(frames.length, 4)
  let offset = directory.length
  frames.forEach(({ size, png }, index) => {
    const position = 6 + index * 16
    directory[position] = directory[position + 1] = size % 256
    directory.writeUInt16LE(1, position + 4)
    directory.writeUInt16LE(32, position + 6)
    directory.writeUInt32LE(png.length, position + 8)
    directory.writeUInt32LE(offset, position + 12)
    offset += png.length
  })
  await writeFile('build/icon.ico', Buffer.concat([directory, ...frames.map(frame => frame.png)]))
} finally {
  await browser.close()
}
