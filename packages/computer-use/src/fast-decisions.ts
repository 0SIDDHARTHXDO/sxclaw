import { operatorStrategy, selectedMenu, wantsPlayback } from '@openassist/shared-contracts'
import { browserExecutables, videoLink, youtubeResults } from './browser-playback'
import { pcDiagnosticTopics } from './mission'
import type { Observation, UiElement } from './types'

const browsers: Record<string, string> = {
  chrome: 'chrome.exe', edge: 'msedge.exe', brave: 'brave.exe', firefox: 'firefox.exe'
}

// Restrict shortcuts to complete requests. Never source a query from a page,
// model message, account identifier, file, instruction suffix or URL.
export function songRequest(task: string) {
  if (task.length > 250 || !wantsPlayback(task) || /[\r\n]/.test(task)) return
  const clean = task.trim().replace(/[“”]/gu, '"').replace(/\s+/gu, ' ')
    .replace(/^(?:bhai )?(?:please |pls )?(?:mere (?:pc|laptop|computer) (?:me|mein|pe|par) )?/i, '')
    .replace(/[.!।]$/u, '').replace(/ (?:please|pls)$/iu, '')
  const prefix = /^(?:(?:in|on) (chrome|edge|brave|firefox)|(chrome|edge|brave|firefox) (?:me|mein|par|pe)) /i.exec(clean)
  const suffix = / (?:in|on) (chrome|edge|brave|firefox)$/i.exec(clean)
  if (prefix && suffix) return
  const named = (prefix?.[1] ?? prefix?.[2] ?? suffix?.[1])?.toLowerCase()
  const request = clean.slice(prefix?.[0].length ?? 0, suffix?.index)
    .replace(/^(?:ek )?(?:new|naye?) tab (?:me|mein|pe) /i,'')
  const english = /^play (.+?) on (?:youtube|you tube|yt)$/iu.exec(request)
    ?? /^open (?:youtube|you tube|yt) and play (.+)$/iu.exec(request)
  const hindi = /^(?:open )?(?:youtube|you tube|yt|यूट्यूब) (?:(?:pe|me|par|mein|पर|में) )?(?:(?:open ka?rke|khol ke|kholo aur|open ka?ro aur) )?(.+?) (?:ba?jao|cha?lao|la?gao|बजाओ|चलाओ|(?:ba?ja|cha?la|la?ga) do|play(?: ka?ro| ka?r ?do)?)$/iu.exec(request)
  const target = (english?.[1] ?? hindi?.[1])?.trim()
  if (!target || /(?:\d[\s-]*){6}|\b(?:sk-|api key|passcode|security code|access token|private key|credit card|debit card|pin code|password|otp)\b|[a-z0-9]{28}/iu.test(target)) return
  const anySong = /^(?:(?:a|any|koi|koy|koi bhi|koy bhi|kuch|ek|कोई भी|कोई) )?(song|music|gana|gaana|गाना)$/iu.exec(target)
  const quoted = /^"([\p{L}\p{M}\p{N} '’-]{1,100})"$/u.exec(target)?.[1]?.trim()
  // An unquoted title must be one simple phrase, never a second instruction,
  // profile selector, address, account detail or negative request.
  const plain = /^[\p{L}\p{M}\p{N} '’-]{1,90}$/u.test(target) && target.split(' ').length <= 12 &&
    !/\b(?:no|not|never|cancel|instead|except|then|and|or|with|from|using|also|but|aur|ya|fir|phir|baad|bina|nahi|nahin|mat|send|share|download|open|login|sign|account|gmail|profile|tab|browser|password|otp|token|secret|click|subscribe|views?|billion|million|http\w*|www|chrome|firefox|brave|edge|youtube|yt|karo|kro|krke|play|delete)\b|\d{5}|फिर|और|भेज|खोल|अकाउंट|पासवर्ड/iu.test(target)
  const title = anySong ? undefined : quoted ?? (plain ? target : undefined)
  const query = anySong?.[1] ?? title
  if (!query || !/[\p{L}\p{N}]/u.test(query)) return
  return { query, title, browser: named ? browsers[named] : undefined }
}

export interface DecisionInput {
  goal: string
  tools: ReadonlySet<string>
  observation: Pick<Observation,'focused'|'windows'>
  apps: readonly string[]
  allApps: boolean
  defaultBrowser?: string | undefined
  previous: readonly {name:string;ok:boolean}[]
  resultLink?: UiElement | undefined
  verifiedSearch?: boolean
}

// Propose ordinary tool calls. The loop still applies approval, entitlement,
// pause, foreground, stale target, audit and result verification at dispatch.
export function fastDecision({goal,tools,observation,apps,allApps,defaultBrowser,previous,resultLink,verifiedSearch}: DecisionInput) {
  if (previous.some(p => !p.ok) || previous.length > 5) return
  const next = (name: string, args: Record<string,unknown>, reason: string, predicates: {kind:string;target:string}[] = []) =>
    tools.has(name) && !previous.some(p => p.name === name)
      ? { name, arguments: JSON.stringify({...args, reasoning:reason, expected_state:{summary:reason,predicates}}) }
      : undefined
  const text = goal.trim()
  if (!previous.length) {
    // A complete library template can start with a read-only inspection. Never
    // derive a click, launch or approval from a saved path or a page title.
    const menu = selectedMenu(text)
    const window = observation.focused
    if (menu && window?.tier === 'full' && !window.elevated && window.visible && !window.cloaked &&
        /^(?:soffice\.bin|soffice\.exe|soffice)$/i.test(window.exe) &&
        (allApps || apps.some(app => app.toLowerCase() === window.exe.toLowerCase())) &&
        window.title.includes('LibreOffice ' + menu[0])) {
      const description = menu[1].endsWith(' toolbar') ? menu[2] : menu[1].split(' › ')[0]
      return next('find_element', { description }, 'Locate the requested control in the active LibreOffice window.')
    }
    const arithmetic = /^(?:calculate |compute )?(sum|mean|median|average|min|max|product)(?: of)?(?: values)?[:]?\s+(-?\d+(?:\.\d+)?(?:,\s*-?\d+(?:\.\d+)?)+)$/i.exec(text)
    if (arithmetic) {
      const values = arithmetic[2]!.split(',').map(Number)
      const kind = arithmetic[1]!.toLowerCase()
      if (values.length <= 500 && values.every(n=>Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER))
        return next('calculate',{operation:kind === 'average' ? 'mean' : kind,values},'Calculate the requested values locally.')
    }
    if (/^(?:please )?(?:check|diagnose|inspect|scan) (?:my |this )?(?:pc|laptop|windows|battery|network|disk space|wi-fi)(?: health)?[.!]?$/i.test(text)) {
      const topic = pcDiagnosticTopics(text)[0]
      if (topic) return next('desktop_diagnostics',{topic},'Check the requested system readings.')
    }
    if (/^(?:list|show|run|build|test) (?:my |the )?(?:project|project tasks|build tasks|test tasks|project tests)[.!]?$/i.test(text))
      return next('project_tasks',{},'Check available project commands.')
  }
  const song = songRequest(text)
  if (!song || !tools.has('youtube_search') || previous.some(p => !['focus_window','open_application','youtube_search','find_element','element_click'].includes(p.name))) return
  const allowed = (exe:string) => browserExecutables.has(exe) && (!song.browser || song.browser === exe) &&
    (allApps || apps.some(app => app.toLowerCase() === exe))
  const matches = observation.windows.filter(w => allowed(w.exe.toLowerCase()) && w.visible && !w.cloaked)
  const front = observation.focused
  if (previous.at(-1)?.name === 'youtube_search') {
    if (front && allowed(front.exe.toLowerCase()) && youtubeResults(front,song.query)) {
      if (verifiedSearch && tools.has('find_element') && tools.has('element_click'))
        return next('find_element', {description:song.title ?? 'Hyperlink'}, 'Check visible video links against the approved request.')
      return next('read_text',{mode:'controls',query:'Hyperlink'},'Inspect visible video links before choosing a result.')
    }
    return
  }
  if (previous.some(p => p.name === 'youtube_search')) {
    if (!verifiedSearch || !front || !allowed(front.exe.toLowerCase()) || front.elevated || front.tier !== 'full') return
    if (previous.at(-1)?.name === 'find_element' && youtubeResults(front,song.query) && resultLink &&
        videoLink(resultLink, song.title))
      return next('element_click',{element_id:resultLink.id},'Open the matching YouTube video.',[{kind:'window_title',target:'YouTube'}])
    if (previous.at(-1)?.name === 'element_click' && tools.has('task_complete'))
      return {name:'task_complete',arguments:JSON.stringify({summary:'Playback verified in the selected browser.'})}
    return
  }
  const target = matches.find(w => w.hwnd === front?.hwnd && w.pid === front.pid) ?? (matches.length === 1 ? matches[0] : undefined)
  if (!target) {
    if (matches.length || previous.length) return
    const choices = [...browserExecutables].filter(allowed)
    const browser = choices.length === 1 ? choices[0] : choices.find(exe => exe === defaultBrowser)
    if (browser) return next('open_application',{name_or_path:browser},'Open the requested browser.',[{kind:'window_exists',target:browser}])
    return
  }
  if (target.tier !== 'full' || target.elevated) return
  if (target.hwnd !== front?.hwnd || target.pid !== front.pid) {
    const label = /\b(?:Google Chrome|Chrome|Microsoft Edge|Brave|Firefox)\b/i.exec(target.title)?.[0]
    if (!label) return
    return next('focus_window',{title_substring:label,window_id:target.hwnd},'Focus the selected browser.',[{kind:'focus_is',target:target.exe}])
  }
  return next('youtube_search',{query:song.query},'Search YouTube in a new tab.',[{kind:'window_title',target:'YouTube'}])
}

export function strategyHint(goal: string, lastFailure: string, tools: ReadonlySet<string>) {
  const route = operatorStrategy(goal)
  const hint = ['Objective check: ' + route.first + '. ' + route.verify + '.']
  if (route.id === 'playback') {
    const song = songRequest(goal)
    if (song && tools.has('youtube_search')) hint.push('Requested search terms: ' + JSON.stringify(song.query) + '.')
    hint.push('For any song, choose a visible music video. Skip ads and Shorts. An open browser or a results page is not playback. Select by unique accessible label, then check the watch title and Pause (k).')
  }
  if (lastFailure) {
    if (['open_application','focus_window','youtube_search'].includes(lastFailure)) {
      if (tools.has('list_windows')) hint.push('Recheck list_windows. Reuse the requested browser and its exact window_id. Avoid opening a duplicate tab or app.')
      hint.push('If the intended window or profile is ambiguous, ask which to use. Inspect the existing tab before continuing.')
    } else if (['type','fill_field','element_click','left_click','key'].includes(lastFailure))
      hint.push('Input may have reached the app. Read back the outcome before proceeding. Never repeat a submission as a recovery step.')
    else hint.push('Use an independent check or ask one specific question about the blocker.')
  }
  return hint.join(' ')
}
