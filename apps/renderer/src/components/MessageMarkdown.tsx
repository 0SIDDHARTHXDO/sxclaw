import { copyText } from '../copy-text'
/**
 * MessageMarkdown — the transcript's markdown renderer, extracted verbatim from
 * ChatPane (Milestone 35) so it can be rendered and tested on its own.
 *
 * It depends on nothing but React and two icons: no stores, no IPC, no desktop API.
 * That is what lets `tests/ui/screens.tsx` mount a real assistant response as a
 * fixture, and it keeps the rendering rules (fenced code blocks with real copy
 * buttons, pipe tables, task lists, headings on the compact scale) in one place.
 */

import { Check, Copy } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'

export interface CodeLabels {
  readonly copy: string
  readonly copied: string
}

// A fenced code block in the transcript, with a header carrying the (machine-literal)
// language tag and a real copy-to-clipboard button. Its own component because the
// "Copied" flash is per-block state; renderMarkdown itself stays a pure function.
function CodeBlock({ code, language, labels }: {
  code: string
  language: string
  labels: CodeLabels
}): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | undefined>(undefined)
  useEffect(() => () => { if (timerRef.current !== undefined) window.clearTimeout(timerRef.current) }, [])
  const onCopy = (): void => {
    void copyText(code).then(() => {
      setCopied(true)
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1200)
    }).catch(() => {
      // Clipboard access can be denied; the code is still selectable in the block.
    })
  }
  return (
    <div className="code-block">
      <div className="code-block-head">
        {language.length > 0 && <span className="code-lang">{language}</span>}
        <button
          type="button"
          className="code-copy"
          onClick={onCopy}
          aria-label={copied ? labels.copied : labels.copy}
          title={copied ? labels.copied : labels.copy}
        >
          {copied ? <Check key="c" size={12} className="glyph-success" /> : <Copy key="o" size={12} />}
          {copied ? labels.copied : labels.copy}
        </button>
      </div>
      <pre><code>{code}</code></pre>
    </div>
  )
}

// A link in the transcript. Opening happens through the validated main-process
// bridge (z.string().url() + assertSafeUrl → shell.openExternal), NEVER by letting
// the frame navigate — preventDefault stops the left-click, and main's will-navigate
// / setWindowOpenHandler guards catch modified clicks. So a link genuinely opens in
// the system browser and can never replace the app window.
function ExternalLink({ url, label }: { url: string; label: string }): React.JSX.Element {
  const onClick = (event: React.MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault()
    void window.desktopApi.app.openExternal(url)
  }
  return (
    <a className="md-link" href={url} title={url} rel="noreferrer" onClick={onClick}>
      {label}
    </a>
  )
}

// Bold, inline code, [label](url) links, and bare http(s) autolinks — the inline
// grammar shared by paragraphs and list items. Code is matched before links so a URL
// inside backticks stays literal code, never a link.
// Inline grammar, tried left-to-right at each position: **bold** must precede the
// *italic* alt (italic's `[^\s*]` after the opening star already rejects a
// following `*`, but ordering keeps it unambiguous); ~~strike~~; the italic alt
// requires its run to be flanked by non-space so "a * b" arithmetic and a lone
// star never match; `code`; a [label](url); a bare url. Underscore emphasis is
// deliberately NOT matched, so snake_case identifiers and `_`-bearing URLs are
// never mangled into italics.
const INLINE_PATTERN =
  /(\*\*[^*]+\*\*|~~[^~]+~~|\*[^\s*](?:[^*]*[^\s*])?\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<]+)/g

// Sentence punctuation is almost never part of a bare URL, so peel a trailing run of
// it off ("see https://x.com." → link "https://x.com" + text "."). Balanced brackets
// are left to the author (Wikipedia-style "..._(disambiguation)" URLs stay intact).
function peelTrailingPunctuation(url: string): readonly [string, string] {
  const match = /[.,;:!?]+$/.exec(url)
  if (match === null) return [url, '']
  const trailing = match[0] ?? ''
  return [url.slice(0, url.length - trailing.length), trailing]
}

type ProseRenderer = (part: string) => React.ReactNode
function inlineNodes(text: string, keyPrefix: string, prose?: ProseRenderer): React.ReactNode[] {
  return text.split(INLINE_PATTERN).map((part, partIndex) => {
    const key = `${keyPrefix}-${String(partIndex)}`
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={key}>{part.slice(2, -2)}</strong>
    if (part.startsWith('~~') && part.endsWith('~~')) return <del key={key}>{part.slice(2, -2)}</del>
    if (part.startsWith('*') && part.endsWith('*')) return <em key={key}>{part.slice(1, -1)}</em>
    if (part.startsWith('`') && part.endsWith('`')) return <code key={key}>{prose ? prose(part.slice(1, -1)) : part.slice(1, -1)}</code>
    const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part)
    if (linkMatch?.[1] !== undefined && linkMatch[2] !== undefined) {
      return <ExternalLink key={key} url={linkMatch[2]} label={linkMatch[1]} />
    }
    if (/^https?:\/\//.test(part)) {
      const [url, trailing] = peelTrailingPunctuation(part)
      return (
        <Fragment key={key}>
          <ExternalLink url={url} label={url} />
          {trailing}
        </Fragment>
      )
    }
    return <span key={key}>{prose ? prose(part) : part}</span>
  })
}

/**
 * Render assistant markdown with the transcript's own rules (fenced code blocks with
 * real copy buttons, headings, lists, tables, links). Exported for the mounted-screen
 * fixture so the response surface can be verified without a live provider.
 */
export /**
 * Parse a GitHub-style pipe table.
 *
 * Returns null unless the block really is one: every line wrapped in pipes and a
 * second line of `:?-{3,}:?` cells matching the header arity. Anything else stays a
 * paragraph, so prose containing a pipe is never mangled into a table.
 */
function parseTable(block: string): { readonly header: string[]; readonly aligns: string[]; readonly rows: string[][] } | null {
  const lines = block.split('\n').map((line) => line.trim()).filter((line) => line.length > 0)
  if (lines.length < 2) return null
  if (!lines.every((line) => line.startsWith('|') && line.endsWith('|'))) return null
  const cells = (line: string): string[] => line.slice(1, -1).split('|').map((cell) => cell.trim())
  const header = cells(lines[0] ?? '')
  const delimiter = cells(lines[1] ?? '')
  if (header.length === 0 || delimiter.length !== header.length) return null
  if (!delimiter.every((cell) => /^:?-{3,}:?$/u.test(cell))) return null
  const aligns = delimiter.map((cell) => {
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    return left && right ? 'center' : right ? 'right' : left ? 'left' : 'left'
  })
  return { header, aligns, rows: lines.slice(2).map(cells) }
}

// Keep blank lines in a fenced snippet, including when the closing fence
// has not arrived in a streamed answer yet.
export function markdownBlocks(content: string): string[] {
  if (!content.includes('```')) return content.split(/\n{2,}/)
  const blocks: string[] = []
  let start = 0
  let fenced = false
  for (const match of content.matchAll(/^ {0,3}```[^\n]*$/gm)) {
    const offset = match.index
    if (fenced) {
      const end = offset + match[0].length
      blocks.push(content.slice(start, end))
      start = end
    } else {
      blocks.push(...content.slice(start, offset).split(/\n{2,}/).filter(part => part.trim()))
      start = offset
    }
    fenced = !fenced
  }
  if (fenced) blocks.push(content.slice(start))
  else blocks.push(...content.slice(start).split(/\n{2,}/).filter(part => part.trim()))
  return blocks
}

export function renderMarkdown(content: string, codeLabels: CodeLabels, prose?: ProseRenderer): React.JSX.Element {
  const renderInline = (text: string, key: string) => inlineNodes(text, key, prose)
  const blocks = markdownBlocks(content)
  return (
    <div className="markdown-body">
      {blocks.map((block, index) => {
        const trimmed = block.trim()
        if (trimmed.startsWith('```')) {
          const language = /^```([\w-]*)/.exec(trimmed)?.[1] ?? ''
          const closed = trimmed.replace(/^```[\w-]*\n?/, '').replace(/```$/, '')
          return <CodeBlock key={index} code={closed} language={language} labels={codeLabels} />
        }
        // Headings: markdown levels 1–6 collapse onto the bubble's compact scale
        // (# → h3 … ### → h5, #### and deeper → h6). Text routes through renderInline
        // so a link or `code` inside a heading stays live, and levels past ## no
        // longer leak their raw hashes into a paragraph.
        // Tables before the generic paragraph fallback: a pipe table is structure,
        // and rendering it as text (the old behaviour) left raw pipes in a reply.
        const table = parseTable(trimmed)
        if (table !== null) {
          return (
            <div key={index} className="md-table-wrap">
              <table className="md-table">
                <thead>
                  <tr>
                    {table.header.map((cell, column) => (
                      <th key={column} style={{ textAlign: table.aligns[column] as 'left' | 'right' | 'center' }}>
                        {renderInline(cell, `th${String(index)}-${String(column)}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {table.header.map((_, column) => (
                        <td key={column} style={{ textAlign: table.aligns[column] as 'left' | 'right' | 'center' }}>
                          {renderInline(row[column] ?? '', `td${String(index)}-${String(rowIndex)}-${String(column)}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
        const heading = /^(#{1,6}) /.exec(trimmed)
        if (heading !== null) {
          const level = heading[1]?.length ?? 1
          const body = renderInline(trimmed.slice(level + 1), `h${String(index)}`)
          if (level === 1) return <h3 key={index}>{body}</h3>
          if (level === 2) return <h4 key={index}>{body}</h4>
          if (level === 3) return <h5 key={index}>{body}</h5>
          return <h6 key={index}>{body}</h6>
        }
        // Blockquote: strip the leading "> " off each line (was leaking the literal
        // marker into a paragraph). pre-wrap on .markdown-body blockquote keeps the
        // intra-quote line breaks; inline grammar still applies to the quoted text.
        if (trimmed.startsWith('>')) {
          const quoted = trimmed.split('\n').map((line) => line.replace(/^>\s?/, '')).join('\n')
          return <blockquote key={index}>{renderInline(quoted, `q${String(index)}`)}</blockquote>
        }
        if (trimmed.startsWith('- ')) {
          return (
            <ul key={index}>
              {trimmed.split('\n').map((line, lineIndex) => {
                const item = line.replace(/^- /, '')
                // GFM task item ("- [ ] todo" / "- [x] done"): render a real, disabled
                // (non-interactive) checkbox so the done/undone state is announced by
                // screen readers and inherits the global accent-color; the disc marker
                // is dropped for these rows. Any non-task line keeps the normal bullet.
                const task = /^\[([ xX])\] (.*)$/.exec(item)
                if (task !== null) {
                  const checked = task[1] === 'x' || task[1] === 'X'
                  return (
                    <li key={lineIndex} className="md-task">
                      <input type="checkbox" checked={checked} disabled />
                      <span>{renderInline(task[2] ?? '', `t${String(index)}-${String(lineIndex)}`)}</span>
                    </li>
                  )
                }
                return <li key={lineIndex}>{renderInline(item, `l${String(index)}-${String(lineIndex)}`)}</li>
              })}
            </ul>
          )
        }
        // Ordered list: a block whose first line is "N. …". The first number seeds
        // the <ol start> so an author writing "3. 4. 5." keeps its numbering; the
        // list markers themselves are restored by the .markdown-body ol CSS (preflight
        // strips them). Each line drops its own "N. " prefix and renders inline.
        const ordered = /^(\d+)\. /.exec(trimmed)
        if (ordered !== null) {
          const start = Number(ordered[1] ?? '1')
          return (
            <ol key={index} start={start}>
              {trimmed.split('\n').map((line, lineIndex) => (
                <li key={lineIndex}>{renderInline(line.replace(/^\d+\.\s/, ''), `o${String(index)}-${String(lineIndex)}`)}</li>
              ))}
            </ol>
          )
        }
        // Thematic break: a block that is ENTIRELY "---" / "***" / "___" (3+ of one
        // marker) is a horizontal rule. Anchored ^…$ over the whole trimmed block, so
        // a setext underline ("text\n---" — a multi-line block) or a divider fenced
        // inside other text never triggers it; only a standalone divider line does.
        if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) return <hr key={index} />
        return <p key={index}>{renderInline(trimmed, `p${String(index)}`)}</p>
      })}
    </div>
  )
}
