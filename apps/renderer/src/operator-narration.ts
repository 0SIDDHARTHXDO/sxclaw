import type { ComputerUseSnapshot } from '@openassist/shared-contracts'

export type SpokenLanguage = 'en' | 'hinglish'
type Phrase = readonly [english: string, hinglish: string]
export interface Cue {
  key: string
  text: string
  priority: 'routine' | 'urgent' | 'end'
}

const phrases: Record<string, Phrase> = {
  consent: ['Please review this task.', 'Task ki permission check kar lijiye.'],
  input: [
    'Check the microphone or use Windows voice typing.',
    'Mic check kijiye ya Windows voice typing use kijiye.'
  ],
  review: ['Please review the dictated text before sending.', 'Bhejne se pehle likha hua text check kar lijiye.'],
  idle: ['No task is running.', 'Abhi koi task nahi chal raha.'],
  capabilities: ['Checking the selected model.', 'Selected model check kar raha hoon.'],
  sheet: ['Working on the spreadsheet.', 'Spreadsheet par kaam kar raha hoon.'],
  deck: ['Building the presentation.', 'Presentation bana raha hoon.'],
  media: ['Processing the media file.', 'Media file process kar raha hoon.'],
  download: ['Downloading the file.', 'File download kar raha hoon.'],
  keyboard: ['Using a keyboard shortcut.', 'Keyboard shortcut use kar raha hoon.'],
  verify: ['Verifying the changes.', 'Changes verify kar raha hoon.'],
  planning: ['I’m checking the steps.', 'Main steps check kar raha hoon.'],
  running: ['I’m working on it.', 'Main kaam kar raha hoon.'],
  list_windows: ['I’m checking open windows.', 'Main open windows dekh raha hoon.'],
  focus_window: ['Switching windows.', 'Window change kar raha hoon.'],
  open_application: ['Opening the app.', 'App khol raha hoon.'],
  read_text: ['Reading the screen.', 'Screen padh raha hoon.'],
  screenshot: ['Checking the screen.', 'Screen check kar raha hoon.'],
  find_element: ['Looking for the control.', 'Sahi button dhoondh raha hoon.'],
  element_click: ['Selecting the control.', 'Button select kar raha hoon.'],
  type: ['Entering text.', 'Text type kar raha hoon.'],
  fill_field: ['Checking the form.', 'Form check kar raha hoon.'],
  drag: ['Moving the selection.', 'Selection move kar raha hoon.'],
  scroll: ['Scrolling the page.', 'Page scroll kar raha hoon.'],
  wait: ['Waiting for a change.', 'Update ka wait kar raha hoon.'],
  web_search: ['Searching the web.', 'Web par search kar raha hoon.'],
  research_capture: ['Collecting a source.', 'Source save kar raha hoon.'],
  research_review: ['Reviewing sources.', 'Sources check kar raha hoon.'],
  calculate: ['Checking the numbers.', 'Calculation check kar raha hoon.'],
  team_work: ['Checking the team’s progress.', 'Team ki progress dekh raha hoon.'],
  workspace_survey: ['Checking project files.', 'Project files check kar raha hoon.'],
  workspace_batch: ['Processing files.', 'Files process kar raha hoon.'],
  project_run: ['Running the project.', 'Project run kar raha hoon.'],
  desktop_diagnostics: ['Checking this PC.', 'PC check kar raha hoon.'],
  paused: ['Paused. Resume when ready.', 'Task pause ho gaya. Ready hon toh resume kijiye.'],
  recovering: [
    'That step didn’t work. I’m checking another approach.',
    'Yeh step nahi chala. Doosra tareeka check kar raha hoon.'
  ],
  awaiting_user: [
    'I need your input. Check the question in Computer Use.',
    'Aapki help chahiye. Computer Use mein sawaal dekhiye.'
  ],
  task_complete: ['Checking the result.', 'Result check kar raha hoon.'],
  completed: ['Task complete.', 'Task poora ho gaya.'],
  failed: [
    'I couldn’t finish the task. Check the details in Computer Use.',
    'Task poora nahi hua. Computer Use mein details dekhiye.'
  ],
  aborted: ['Task stopped.', 'Task rok diya hai.'],
  ready: ['Ready for your next task.', 'Agla task bataiye.'],
  preview: ['This is how I’ll announce progress and results.', 'Main aapko kaam ki progress aur result bataunga.'],
  blocked: ['Please check the app permissions.', 'App ki permission check kar lijiye.'],
  focus: [
    'The window changed. Please select the correct window.',
    'Window badal gayi. Sahi window select kijiye.'
  ],
  connection: ['Check the model connection.', 'Model ka connection check kijiye.']
}

export function phrase(key: string, language: SpokenLanguage): string {
  const line = Object.hasOwn(phrases, key) ? phrases[key] : phrases.running
  return line![language === 'en' ? 0 : 1]
}

// Never speak raw screenshots, tool arguments, URLs, identifiers or model output.
// Even desktop task names can contain credentials and names of private contacts.
export function operatorCue(s: ComputerUseSnapshot, lang: SpokenLanguage): Cue | null {
  if (['idle', 'disabled'].includes(s.state)) return null
  const terminal = ['completed', 'failed', 'aborted'].includes(s.state)
  const action = s.currentAction?.trim().toLowerCase().replaceAll(' ', '_') ?? ''
  const alias: Record<string, string> = {
    left_click: 'element_click',
    right_click: 'element_click',
    browser_page: 'scroll',
    youtube_search: 'web_search',
    research_find: 'web_search',
    thinking: 'planning',
    planning_and_reviewing_the_task: 'planning',
    checking_the_first_step: 'planning',
    checking_model_capabilities: 'capabilities',
    checking_whether_this_model_can_read_images: 'capabilities',
    sheet_write: 'sheet',
    sheet_chart: 'sheet',
    deck_build: 'deck',
    media_convert: 'media',
    media_edit: 'media',
    after_effects_render: 'media',
    after_effects_edit: 'media',
    download_file: 'download',
    key: 'keyboard'
  }
  let label: string = s.state
  if (s.state === 'running') {
    const name = Object.hasOwn(alias, action) ? alias[action]! : action
    label = /^watching_|^waiting_/.test(name)
      ? 'wait'
      : /^checking_windows/.test(name)
        ? 'desktop_diagnostics'
        : /^opening_/.test(name)
          ? 'open_application'
          : /^verified_/.test(name)
            ? 'verify'
            : [
                  'type',
                  'wait',
                  'list_windows',
                  'focus_window',
                  'open_application',
                  'read_text',
                  'screenshot',
                  'find_element',
                  'capabilities',
                  'planning',
                  'sheet',
                  'deck',
                  'media',
                  'download',
                  'keyboard',
                  'element_click',
                  'fill_field',
                  'drag',
                  'scroll',
                  'web_search',
                  'research_capture',
                  'research_review',
                  'calculate',
                  'team_work',
                  'workspace_survey',
                  'workspace_batch',
                  'project_run',
                  'desktop_diagnostics',
                  'task_complete'
                ].includes(name)
              ? name
              : 'running'
  }
  const priority = terminal
    ? 'end'
    : ['paused', 'recovering', 'consent', 'awaiting_user'].includes(label)
      ? 'urgent'
      : 'routine'
  let text = phrase(label, lang)
  if (s.state === 'completed') {
    const counts = s.summary?.match(/^(\d{1,2})\/(\d{1,2}) Windows checks available/)
    if (counts)
      text +=
        lang === 'en'
          ? ' ' + counts[1] + ' of ' + counts[2] + ' checks returned results.'
          : ' ' + counts[2] + ' mein se ' + counts[1] + ' checks ke results mil gaye.'
    else if (s.goal && s.goal.total > 1)
      text +=
        lang === 'en'
          ? ' ' + s.goal.completed + ' of ' + s.goal.total + ' goals verified.'
          : ' ' + s.goal.total + ' mein se ' + s.goal.completed + ' goals verify hue.'
    if (s.liveMode) text += ' ' + phrase('ready', lang)
  } else if (s.state === 'failed') {
    text = issueCue(s.error || s.summary || '', lang)
  }
  return { key: (s.sessionId || 'new') + '/' + label, text, priority }
}
export function issueCue(error: string, lang: SpokenLanguage): string {
  if (/dictated text|text limit/i.test(error)) return phrase('review', lang)
  if (/speech|microphone|dictation|recognizer/i.test(error)) return phrase('input', lang)
  if (/^no task is running/i.test(error)) return phrase('idle', lang)
  const cause = /window|foreground|focus/i.test(error)
    ? 'focus'
    : /access|permissions?|approve|task permissions/i.test(error)
      ? 'blocked'
      : /provider|model|connection|network/i.test(error)
        ? 'connection'
        : null
  return phrase('failed', lang) + (cause ? ' ' + phrase(cause, lang) : '')
}
export function localVoice(voices: readonly SpeechSynthesisVoice[], selected: string, lang: SpokenLanguage) {
  const usable = voices.filter((v) => v.localService)
  return (
    usable.find((v) => v.voiceURI === selected) ??
    usable.find((v) => lang === 'hinglish' && /^en[-_]IN/i.test(v.lang)) ??
    usable.find((v) => /^en/i.test(v.lang) && /David|Mark|George|Ravi|James/i.test(v.name)) ??
    usable.find((v) => /^en/i.test(v.lang)) ??
    usable[0]
  )
}
