import { randomBytes } from 'node:crypto'
import type { ServerResponse } from 'node:http'

/** Serve the receipt locally so returning to an authenticated app never needs a second network request. */
export function sendAuthReceipt(response: ServerResponse, state: 'signed-in' | 'failed' | 'closed', signup = false): void {
  const nonce = randomBytes(18).toString('base64')
  const success = state === 'signed-in'
  const title = success ? (signup ? 'Your account is ready.' : 'Welcome back.') : state === 'closed' ? 'Return to SXCLAW.' : 'Try signing in again.'
  const message = success ? 'You’re signed in on this computer. Continue in the SXCLAW window whenever you’re ready.'
    : state === 'closed' ? 'Open the desktop app to see your current account and workspace.'
    : 'The desktop app couldn’t finish this request. Start a fresh sign-in from SXCLAW on this computer.'
  response.writeHead(state === 'failed' ? 409 : 200, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  })
  response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · SXCLAW</title><script nonce="${nonce}">if(location.search)history.replaceState(null,'','/auth/return')</script>
<style nonce="${nonce}">
:root{color-scheme:dark;font:16px/1.55 "Segoe UI",system-ui,sans-serif;color:#f4f1eb;background:#181719}
*{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;grid-template-rows:auto 1fr auto;background:radial-gradient(ellipse at 65% 38%,#302b36 0,transparent 54%)}
header,footer{padding:20px clamp(20px,5vw,80px);display:flex;align-items:center;gap:14px}
header{border-bottom:1px solid #39363c;font-weight:700;letter-spacing:.06em}header span{font-size:.9rem;font-weight:400;letter-spacing:normal;color:#bab4c2;border-left:1px solid #4b4650;padding-left:14px}
main{width:min(92vw,530px);margin:auto;padding:40px 0}
article{background:linear-gradient(145deg,#2d2a30,#211f23 70%);border:1px solid #504951;border-radius:22px;padding:clamp(25px,6vw,48px);box-shadow:0 28px 80px #09080a55;animation:arrive .42s ease-out}
.mark{display:block;width:64px;height:64px;filter:drop-shadow(0 6px 15px #17141c99)}
.state{display:flex;align-items:center;gap:8px;margin:30px 0 6px;color:${state === 'failed' ? '#f6c090' : '#c3b4dd'};font-size:.91rem;font-weight:600}
h1{margin:0;font-size:clamp(2rem,6vw,3.15rem);line-height:1.1;letter-spacing:-.045em}p{margin:17px 0 0;color:#d0cad2}
details{margin-top:30px;border-top:1px solid #464048}summary{cursor:pointer;padding:14px 3px;min-height:44px;color:#e1d7f0;font-weight:600}summary:hover{color:#fff}summary:focus-visible{outline:2px solid #baa2e7;outline-offset:4px;border-radius:4px}details p{margin:0 0 4px;font-size:.96rem}footer{justify-content:center;font-size:.87rem;color:#b4acb9}
@keyframes arrive{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}@media(prefers-reduced-motion:reduce){article{animation:none}}
</style></head><body><header>SXCLAW<span>Desktop</span></header><main><article>
<svg class="mark" aria-hidden="true" viewBox="0 0 64 64"><rect x="1" y="1" width="62" height="62" rx="14" fill="#242326" stroke="#504D53" stroke-width="2"/><path fill="#F4F1EA" d="M48 14H27c-4 0-6 1-9 5l-5 7c-2 3-1 6 3 7l18 5-4 5H14l-6 8h23c4 0 6-1 9-5l6-8c2-3 1-6-3-7l-18-5 4-5h14z"/><path fill="#B4A0E5" d="m48 23 9-8-8 18-5-5z"/></svg>
<div class="state">${success ? '✓ &nbsp; Signed in to SXCLAW' : state === 'failed' ? 'Sign-in interrupted' : 'Desktop sign-in'}</div>
<h1>${title}</h1><p>${message}</p><details><summary>${state === 'failed' ? 'How to retry' : 'Where is my workspace?'}</summary><p>${state === 'failed' ? 'Choose Sign in in the desktop app and use the newest browser tab or email link.' : 'Select SXCLAW on your Windows taskbar. If it’s minimized, use Alt + Tab to switch back.'}</p></details>
</article></main><footer>You can close this browser tab.</footer></body></html>`)
}
