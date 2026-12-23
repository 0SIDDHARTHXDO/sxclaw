import { expect, it } from 'vitest'
import { releaseNoteItems } from './release-notes'

it.each(['SXCLAW 0.1.41 for Windows x64', 'SXCLAW v0.1.58 for Windows', 'SXCLAW 0.1.58', 'SXCLAW 0.1.58 for Windows arm64'])(
  'renders only actual changes under %s', heading => {
    expect(releaseNoteItems(heading + '\r\n\r\n- One\n* Two\n• Three')).toEqual(['One', 'Two', 'Three'])
  }
)
it('preserves unbulleted text and version references in change descriptions', () => {
  expect(releaseNoteItems('SXCLAW 0.1.58 improves setup\n- Fix A-B')).toEqual(['SXCLAW 0.1.58 improves setup', 'Fix A-B'])
  expect(releaseNoteItems(undefined)).toEqual([])
})
