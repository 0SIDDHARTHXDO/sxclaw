import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, CheckCheck, Search, X } from 'lucide-react'
import { browseDesktopMenus, desktopApps, desktopMenuCount, menuTask, type DesktopMenu } from '@openassist/shared-contracts'

import { Select } from '../primitives/Select'

const actionFilters = [
  { value: '', label: 'All actions' },
  { value: 'tasks', label: 'Daily tasks' },
  ...desktopApps.map(value => ({ value, label: value }))
]

const starters: readonly DesktopMenu[] = [
  ['Browser', 'Check the source and playback status', 'Find a video and verify playback'],
  ['Browser', 'Collect links and check conflicting claims', 'Compare sources across tabs'],
  ['Files', 'Compare file sizes and hashes without changing originals', 'Find duplicate files'],
  ['Forms', 'Check required fields and stop before sending', 'Review a form'],
  ['Media', 'Reopen the copy and check its dimensions', 'Resize an image'],
  ['Windows', 'Read the exact error and check the result of each approved fix', 'Diagnose an app problem'],
  ['Messages', 'Verify the recipient and leave the draft unsent', 'Prepare a reply'],
  ['Spreadsheet', 'Reconcile totals against the original rows', 'Check a workbook'],
  ['Editor', 'Check the build result and locate the first failing step', 'Investigate a failed build'],
  ['Browser', 'Verify the final file and report any incomplete download', 'Monitor a download'],
  ['Presentation', 'Check for clipping and missing images on each slide', 'Review a slide deck'],
  ['Calendar', 'Check time zones and overlaps without sending invitations', 'Check a meeting time']
]

function instruction([app, section, name]: DesktopMenu) {
  if (!desktopApps.some(item => item === app)) return name + '. ' + section + '. '
  return menuTask([app, section, name]) + ' '
}

export function OperatorActions({ onPick }: { onPick: (task: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [app, setApp] = useState('')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(30)
  const results = useMemo(() => {
    if (!open) return []
    const terms = query.toLowerCase().trim().split(/\s+/)
    const tasks = !app || app === 'tasks'
      ? starters.filter(row => terms.every(t => row.join(' ').toLowerCase().includes(t))) : []
    return app === 'tasks' ? tasks : [...tasks, ...browseDesktopMenus(app, query)]
  }, [app, query, open])
  function reset() {
    setLimit(30)
    list.current?.scrollTo(0, 0)
  }
  return (
    <>
      <button type="button" className="op-actions-open" aria-haspopup="dialog" onClick={() => {
        setOpen(true)
        dialog.current?.showModal()
        search.current?.focus()
      }}>
        <BookOpen size={15} />Action library
      </button>
      <dialog className="op-actions" ref={dialog} aria-label="Action library" onCancel={event => {
        event.preventDefault()
        dialog.current?.close()
      }} onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          dialog.current?.close()
        }
      }} onClose={() => {
        setOpen(false)
        setApp('')
        setQuery('')
        reset()
      }}>
        <div className="op-actions-heading">
          <BookOpen size={17} /><h2>Action library</h2>
          <button type="button" aria-label="Close action library" onClick={() => dialog.current?.close()}><X size={17} /></button>
        </div>
        <div className="op-actions-filters">
          <label><Search size={16} />
            <input type="search" aria-label="Search actions" placeholder="Search tasks and LibreOffice actions" maxLength={140}
              ref={search} value={query} onChange={event => { setQuery(event.target.value); reset() }} />
          </label>
          <Select label="Filter actions" options={actionFilters} value={app} searchable={false}
            onValueChange={value => { setApp(value); reset() }} />
        </div>
        <div className="op-actions-stats" role="status">
          <span>{results.length.toLocaleString('en-US')} {results.length === 1 ? 'result' : 'results'}</span>
          <span>Select to add to your draft</span>
        </div>
        <div className="op-actions-results" ref={list}>
          {results.slice(0, limit).map(row => (
            <button type="button" key={row.join('/')} onClick={() => {
              dialog.current?.close()
              onPick(instruction(row))
            }}>
              <span>{row[0]}</span>
              <span><strong>{row[2]}</strong><small>{row[1]}</small></span>
              <ArrowUpRight size={15} />
            </button>
          ))}
          {!results.length && <p>No matching action. Try a shorter name or choose All actions.</p>}
          {limit < results.length && <button type="button" onClick={() => setLimit(limit + 30)}>Show more actions</button>}
        </div>
        <footer><CheckCheck size={16} />
          <span>{starters.length} task templates and {desktopMenuCount.toLocaleString('en-US')} LibreOffice paths.
            Menu availability depends on the installed version and selection.</span>
        </footer>
      </dialog>
    </>
  )
}
