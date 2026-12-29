import { StrictMode } from 'react'
import { beginStartupTrace, markStartup } from './startup-trace'
import { createRoot } from 'react-dom/client'
import { TitleBar } from './components/TitleBar'
import { App } from './App'
import { AuthGate } from './components/AuthGate'
import './styles/tokens.css'
import './styles/typography.css'
import './styles.css'
import './aperture/aperture.css'
import './primitives/primitives.css'
import './shell/shell.css'
import './styles/premium.css'
import './command/command.css'
import './mission/mission.css'
import './styles/hardening.css'
/* The refinement pass runs LAST: it polishes the Aperture primitives and the IDE
   chrome without renaming any structural selector the E2E journeys bind to. */
import './styles/refinement.css'
import './styles/designer.css'
import './styles/extension-session-j.css'
import './styles/neutral-workbench.css'
import './styles/marketplace.css'
import './styles/inline-ai.css'
import './styles/toolchain-selections.css'
import './styles/model-setup.css'
/* Motion suite LAST so its reduced-motion gates win the cascade over earlier sheets. */
import './motion/motion-suite.css'
import './styles/studio.css'
import './styles/update-surface.css'
import './styles/charcoal.css'
import './styles/operator-live.css'
import './code/ide-conversation.css'
import './styles/charcoal-polish.css'
/* Load the readability and shared desktop layers after the compact defaults. */
import './styles/ide-readable-polish.css'
import './styles/product-premium.css'

// Before React mounts: the trace window must include module evaluation, which is
// where the entry chunk's own cost lands. No-op unless OPENASSIST_STARTUP_TRACE=1.
beginStartupTrace()
markStartup('module-eval-done')

const root = document.getElementById('root')
if (!root) throw new Error('Renderer root element was not found')

createRoot(root).render(
  <StrictMode>
    {/* Window chrome renders before (and around) everything — the auth gate and
        the shell both sit below the frameless custom title bar. */}
    <TitleBar />
    <AuthGate>
      <App />
    </AuthGate>
  </StrictMode>
)
markStartup('render-called')

// The first animation frame after render() is the first chance the browser had to
// paint the committed tree — the closest in-renderer proxy for "something visible".
requestAnimationFrame(() => {
  markStartup('first-frame')
  requestAnimationFrame(() => markStartup('second-frame'))
})
