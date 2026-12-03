import type { AtRule, Document, Root, Rule, Plugin } from 'postcss'

/** Resolve CSS and imperative motion from the same app setting. Native media
 * queries otherwise defeat an explicit Full setting whenever Windows reduces
 * animation, while ignoring an explicit Reduced setting on a full-motion OS. */
export const motionMedia = (): Plugin => ({
  postcssPlugin: 'sxclaw-resolved-motion',
  Once(root) {
    root.walkAtRules('media', media => {
      const match = /^\(prefers-reduced-motion:\s*(reduce|no-preference)\)$/u.exec(media.params.trim())
      if (!match) return
      const mode = match[1] === 'reduce' ? 'reduced' : 'full'
      media.walkRules(rule => {
        // Keyframe steps are not document selectors.
        let parent: AtRule | Document | Root | Rule | undefined = rule.parent
        while (parent && parent !== media) {
          if (parent.type === 'atrule' && /keyframes$/u.test(parent.name)) return
          parent = parent.parent
        }
        rule.selectors = rule.selectors.map(selector => {
          if (/^(?:html|:root)(?=[\s.#[:>+~]|$)/u.test(selector)) {
            return selector.replace(/^(html|:root)/u, `$1:where([data-motion="${mode}"])`)
          }
          return `:where(:root[data-motion="${mode}"]) ${selector}`
        })
      })
      media.replaceWith(...(media.nodes ?? []))
    })
  }
})
