import { describe, expect, it } from 'vitest'
import { markdownBlocks } from '../components/MessageMarkdown'
import { elapsedLabel } from './IdeConversation'

describe('IDE conversation', () => {
  it('shows elapsed time across minute and hour boundaries without wrapping hours', () => {
    expect([-100, 0, 59999, 60000, 3600000, 90061000].map(elapsedLabel)).toEqual([
      '00:00', '00:00', '00:59', '01:00', '1:00:00', '25:01:01'
    ])
  })

  it('preserves blank lines during and after streaming a fenced code block', () => {
    const partial = ['```ts', 'const a = 1', '', 'const b = 2'].join('\n')
    expect(markdownBlocks('Example\n' + partial).map(block => block.trim())).toEqual(['Example', partial])
    const complete = partial + '\n```'
    expect(markdownBlocks('Example\n' + complete + '\nDone').map(block => block.trim())).toEqual(['Example', complete, 'Done'])
  })
})
