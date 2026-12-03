import { describe, expect, it } from 'vitest'
import { parseEditorConfig, resolveEditorConfig, resolveIndentation } from './editorconfig'

/** The exact shape every template writes (base section). */
const BASE = `root = true

[*]
charset = utf-8
indent_style = space
indent_size = 2
`

describe('editorconfig indentation subset', () => {
  it('applies the base section to any file', () => {
    expect(resolveEditorConfig(BASE, 'src/index.ts')).toEqual({ insertSpaces: true, tabSize: 2 })
  })

  it('lets a later matching section override the base for its language', () => {
    const python = `${BASE}
[*.py]
indent_size = 4
`
    expect(resolveEditorConfig(python, 'main.py')).toEqual({ insertSpaces: true, tabSize: 4 })
    expect(resolveEditorConfig(python, 'README.md')).toEqual({ insertSpaces: true, tabSize: 2 })
  })

  it('supports tab indentation with an explicit width', () => {
    const go = `${BASE}
[*.go]
indent_style = tab
tab_width = 4
`
    expect(resolveEditorConfig(go, 'cmd/app/main.go')).toEqual({ insertSpaces: false, tabSize: 4 })
  })

  it('supports brace globs and path patterns', () => {
    const text = `${BASE}
[*.{c,cc,cpp,h,hpp}]
indent_size = 4
[src/generated/*.ts]
indent_size = 8
`
    expect(resolveEditorConfig(text, 'src/util.cpp')).toEqual({ insertSpaces: true, tabSize: 4 })
    expect(resolveEditorConfig(text, 'src/generated/api.ts')).toEqual({ insertSpaces: true, tabSize: 8 })
    // A path pattern does not match the same basename outside that directory.
    expect(resolveEditorConfig(text, 'api.ts')).toEqual({ insertSpaces: true, tabSize: 2 })
  })

  it('returns null when nothing in the file is indentation-related', () => {
    expect(resolveEditorConfig('[*]\ncharset = utf-8\n', 'main.ts')).toBeNull()
    expect(resolveEditorConfig('', 'main.ts')).toBeNull()
    expect(resolveEditorConfig('# only a comment\n', 'main.ts')).toBeNull()
  })

  it('ignores malformed values instead of guessing', () => {
    const text = `${BASE}
[*.py]
indent_size = huge
indent_style = spaces-ish
`
    expect(resolveEditorConfig(text, 'main.py')).toEqual({ insertSpaces: true, tabSize: 2 })
    // Out-of-range numbers are ignored; the base section still applies.
    expect(parseEditorConfig('[*]\nindent_size = 99\n')).toHaveLength(1)
  })

  it('applies sections in file order (last match wins)', () => {
    const text = `${BASE}
[*.py]
indent_size = 4
[main.py]
indent_size = 8
`
    expect(resolveEditorConfig(text, 'main.py')).toEqual({ insertSpaces: true, tabSize: 8 })
    expect(resolveEditorConfig(text, 'other.py')).toEqual({ insertSpaces: true, tabSize: 4 })
  })
})

it('inherits indentation per key and respects nested root boundaries', () => {
  const configs = new Map([
    ['', '[*]\nindent_style = tab\ntab_width = 3'],
    ['app', '[src/*.cs]\ntab_width = 6'],
    ['app/src/vendor', 'root = true\n[*]\nindent_size = 2']
  ])
  expect(resolveIndentation('app/src/Invoice.cs', configs)).toEqual({insertSpaces:false, tabSize:6})
  expect(resolveIndentation('app/Invoice.cs', configs)).toEqual({insertSpaces:false, tabSize:3})
  expect(resolveIndentation('app/src/vendor/File.cs', configs)).toEqual({insertSpaces:true, tabSize:2})
  expect(resolveEditorConfig('[*]\nindent_size = 2oops','file.js')).toBeNull()
})
