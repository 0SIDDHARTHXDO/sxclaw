import { it, expect } from 'vitest'
import { browseDesktopMenus, desktopApps, desktopHints, desktopMenuCount, menuTask, operatorStrategy } from '@openassist/shared-contracts'
import { fastDecision } from './fast-decisions'
import { TaskSkills } from './task-skills'

it('ships distinct per-app paths and no executable instructions', () => {
  const rows = browseDesktopMenus('', '')
  expect(desktopMenuCount).toBeGreaterThanOrEqual(2000)
  expect(rows.length).toBe(desktopMenuCount)
  expect(new Set(rows.map(([app,,name]) => app + name.toLowerCase())).size).toBe(rows.length)
  for (const [app, path, name] of rows) {
    expect(desktopApps).toContain(app)
    expect(name).toBeTruthy()
    expect(path).toBeTruthy()
    expect(path + name).not.toMatch(/https?:|\.uno:|powershell|macro|script|javascript|shell|password|[\r\n<>]/i)
    const task = menuTask([app, path, name])
    expect(desktopHints(task)).toEqual([[app, path, name]])
    expect(operatorStrategy(task).label).toBe(app)
  }
})

it('starts only with inspection, inside the approved application and document type', () => {
  const goal = menuTask(['Calc', 'View › Freeze Cells', 'Freeze First Row'])
  const focused = { hwnd: 2, pid: 3, tier: 'full' as const, visible: true, cloaked: false, elevated: false,
    exe: 'soffice.bin', className: 'SALFRAME', title: 'Budget - LibreOffice Calc', rect: { x: 0, y: 0, width: 600, height: 500 } }
  const request = { goal, apps: ['soffice.bin'], allApps: false, tools: new Set(['find_element', 'element_click']),
    observation: { focused, windows: [focused] }, previous: [] }
  const start = fastDecision(request)
  expect(start?.name).toBe('find_element')
  expect(JSON.parse(start!.arguments).description).toBe('View')
  expect(fastDecision({ ...request, apps: [] })).toBeUndefined()
  expect(fastDecision({ ...request, goal: goal + ' with edits' })).toBeUndefined()
  for (const override of [{ exe: 'chrome.exe' }, { elevated: true }, { title: 'LibreOffice Draw' }]) {
    expect(fastDecision({ ...request, observation: { focused: { ...focused, ...override }, windows: [] } })).toBeUndefined()
  }
})

it('finds the menu and action name without confusing product variants', () => {
  const target = ['Calc', 'View › Freeze Cells', 'Freeze First Row']
  expect(browseDesktopMenus('Calc', 'first row freeze')).toContainEqual(target)
  expect(browseDesktopMenus('Writer', 'freeze first row')).toEqual([])
  expect(desktopHints('LibreOffice Calc mein freeze first row karo')).toEqual([target])
  expect(operatorStrategy('In LibreOffice Calc, use View › Freeze Cells › Freeze First Row.')).toMatchObject({
    label: 'Calc', first: 'View › Freeze Cells › Freeze First Row', verify: expect.stringMatching(/pinned headers/)
  })
  expect(desktopHints('In LibreOffice Calc, use View › Freeze Cells › Freeze First Row.')).toEqual([target])
  expect(desktopHints('Sort this document')).toEqual([])
  expect(desktopHints('LibreOffice Calc and LibreOffice Draw, freeze first row')).toEqual([])
})

it('limits guidance to user-selected, allowed, foreground actions', () => {
  const goal = 'LibreOffice Calc mein freeze first row karo'
  const hints = new TaskSkills(new Set(['element_click', 'find_element']))
  const guide = (task: string) => hints.guide(task, new Set(), '', 1, 1, 30)
  expect(guide(goal)).toContain('Calc › View › Freeze Cells › Freeze First Row')
  expect(guide('Enter "' + goal + '"')).not.toContain('Freeze First Row')
  expect(guide('Read https://example.test/LibreOffice/Calc/Freeze/First/Row')).not.toContain('Freeze First Row')
  expect(new TaskSkills(new Set(['read_text'])).guide(goal, new Set(), '', 1, 1, 30)).not.toMatch(/element_click|Freeze First Row/)
})
