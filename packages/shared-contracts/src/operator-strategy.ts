import { desktopHints, menuCheck } from './operator-menus'

/** Routing hints only. Never use a matching word as authority to act. */
export const youtubeTask = /\b(?:youtube|you tube|yt)\b|यूट्यूब/iu
export function wantsPlayback(task: string): boolean {
  return youtubeTask.test(task) &&
    /\b(?:play|cha?la(?:o|na)?|ba?ja(?:o|na)?|chlaa?o|laga(?:o|na)?|lga(?:o|na)?)\b|चलाओ|बजाओ/iu.test(task) &&
    !/\b(?:don['’]?t|do not|mat|nahi|nhi|without|pause|stop|playlist|how to|explain|translate|instructions)\b|मत|नहीं/iu.test(task)
}

const routes = [
  ['playback', 'YouTube', 'Find the requested video', 'Check that playback started', wantsPlayback],
  ['communication', 'Messages', 'Check the recipient and draft', 'Check delivery before any retry', /\b(?:whatsapp|gmail|outlook|email|reply|message|bhejo|bhejna)\b/i],
  ['project', 'Development', 'Inspect project tools', 'Check build or test output', /\b(?:compile|debug|project|codebase|repo|build|compiler|apk)\b/i],
  ['diagnostics', 'PC health', 'Check the affected system', 'Compare with the original symptom', /\b(?:pc|windows|laptop|troubleshoot|wi-?fi|diagnos\w*|driver|battery)\b/i],
  ['data', 'Data analysis', 'Inspect the inputs', 'Verify counts and totals', /\b(?:csv|tsv|spreadsheet|excel|calculate|average|median|audit|compare exports)\b/i],
  ['creative', 'Media', 'Inspect the source and format', 'Reopen and check the export', /\b(?:crop|edit|photo|image|photoshop|premiere|resolve|resize|trim|export)\b/i],
  ['office', 'Documents', 'Check the format and content', 'Review the finished document', /\b(?:slides?|document|word|pdf|presentation|deck|powerpoint)\b/i],
  ['research', 'Research', 'Gather relevant sources', 'Cross-check the evidence', /\b(?:research|sources|citations?|compare|look up|investigate)\b/i],
  ['browser', 'Browser', 'Identify the right tab', 'Verify the page and result', /\b(?:browser|chrome|firefox|edge|brave|youtube|website|form|tab)\b/i],
  ['files', 'Files', 'Confirm the selected files', 'Check the file changes', /\b(?:folder|files?|downloads?|rename|organize)\b/i]
] as const

export function operatorStrategy(goal: string) {
  const intent = goal.replace(/https?:\/\/\S+|"[^"]*"|\x60[^\x60]*\x60/gi, ' ')
  const menus = /\blibreoffice\b/i.test(intent) ? desktopHints(intent) : []
  if (menus.length === 1) {
    const menu = menus[0]!
    return { id: 'desktop' as const, label: menu[0], first: menu[1] + ' › ' + menu[2], verify: menuCheck(menu) }
  }
  const route = routes.find(([, , , , test]) => typeof test === 'function' ? test(intent) : test.test(intent))
  const [id, label, first, verify] = route ?? ['desktop', 'Desktop', 'Identify the target', 'Check the requested result'] as const
  return { id, label, first, verify }
}
