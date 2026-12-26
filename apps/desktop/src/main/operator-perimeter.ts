import { paletteStyles } from './operator-palette'

export const head = `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><style>
${paletteStyles}
*{box-sizing:border-box}body{margin:0;background:transparent;overflow:hidden;color:#faf9ff;font:500 13px/1.4 "Segoe UI",system-ui,sans-serif}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`

// A single transparent perimeter avoids the minimum native window size on
// Windows. CSS borders can bleed into a second pixel at fractional scale.
export const perimeterHtml = head + `
html,body{margin:0;background:transparent;pointer-events:none}
body{position:fixed;inset:0;color:var(--cursor-accent)}
body.pulse:not(.paused){animation:breathe 2.4s ease-in-out infinite!important}
@media(prefers-reduced-motion:reduce){
  body.pulse:not(.paused){animation:soft 3.2s ease-in-out infinite!important}
}
@keyframes soft{0%,100%{opacity:1}50%{opacity:.7}}
canvas{display:block;width:100%;height:100%;image-rendering:pixelated}
body.paused{color:var(--cursor-paused);animation:none}
@keyframes breathe{0%,100%{opacity:.98}50%{opacity:.44}}
</style><body><canvas></canvas></body></html>`

// Allocate one pixel per display pixel. Paint only on resize or tone change.
// The compositor handles the soft pulse without an animation timer in main.
export const perimeterScript = `(() => {
  const canvas = document.querySelector('canvas')
  if (canvas.dataset.ready) return
  const paint = () => {
    const w = canvas.width, h = canvas.height
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = getComputedStyle(document.body).color
    ctx.fillRect(0,0,w,1)
    ctx.fillRect(0,h-1,w,1)
    ctx.fillRect(0,1,1,h-2)
    ctx.fillRect(w-1,1,1,h-2)
  }
  const resize = size => {
    // A virtual display can report the host's device pixel content box.
    // Prefer native rounding only within a pixel of the current viewport.
    const pixels = (css, actual) => Math.abs(actual - css * devicePixelRatio) <= 1
      ? actual : Math.round(css * devicePixelRatio)
    canvas.width = pixels(innerWidth, size?.inlineSize)
    canvas.height = pixels(innerHeight, size?.blockSize)
    paint()
  }
  new ResizeObserver(entries => resize(entries[0].devicePixelContentBoxSize?.[0]))
    .observe(canvas,{box:'device-pixel-content-box'})
  new MutationObserver(paint).observe(document.body,{attributeFilter:['class','data-palette']})
  resize()
  canvas.dataset.ready = 'true'
})()`
