import {
  tutorialStateSchema,
  type TutorialItem,
  type TutorialState
} from '@openassist/shared-contracts'

interface CatalogItem {
  readonly id: string
  readonly title: string
  readonly prompt: string
}

interface CatalogCategory {
  readonly id: string
  readonly title: string
  readonly items: readonly CatalogItem[]
}

/**
 * Guided prompts that teach one capability each. They only ever populate the composer, so nothing
 * runs until the user sends it, and every risky step still goes through the approval flow.
 */
export const TUTORIAL_CATALOG: readonly CatalogCategory[] = [
  {
    id: 'make-it-personal',
    title: 'Make It Personal',
    items: [
      {
        id: 'personal-identity',
        title: 'Teach me who you are',
        prompt: 'Explain what your IDENTITY, SOUL, and USER memory files are for, then suggest a short starter draft for each based on what you already know about me. Do not save anything yet.'
      },
      {
        id: 'personal-memory',
        title: 'Remember a fact about me',
        prompt: 'I want you to remember a durable fact about how I work. Ask me for the fact, show me exactly the bullet you would add to MEMORY.md, and wait for my confirmation before writing it.'
      },
      {
        id: 'personal-daily-note',
        title: 'Start a daily note',
        prompt: 'Summarise what I have worked on in this conversation as two or three short bullets suitable for today\'s daily note, then show them to me before appending anything.'
      },
      {
        id: 'personal-redaction',
        title: 'Protect a private phrase',
        prompt: 'Explain how the redaction list keeps sensitive strings out of anything sent to a model provider, and help me decide which phrases from my work are worth adding.'
      }
    ]
  },
  {
    id: 'daily-briefing',
    title: 'Daily Briefing',
    items: [
      {
        id: 'briefing-workspace',
        title: 'Brief me on this folder',
        prompt: 'List the top level of my workspace, then give me a short briefing on what this project appears to be, what the main entry points are, and what looks unfinished.'
      },
      {
        id: 'briefing-changes',
        title: 'What changed recently',
        prompt: 'Use git status and git log to summarise what changed in this workspace recently. Report only what the commands actually show and flag anything that looks unintentional.'
      },
      {
        id: 'briefing-todos',
        title: 'Collect open TODOs',
        prompt: 'Search this workspace for TODO and FIXME comments, group them by file, and tell me which three look most important to resolve first.'
      },
      {
        id: 'briefing-plan',
        title: 'Plan my next hour',
        prompt: 'Based on what you can see in my workspace and my memory files, propose a realistic plan for the next hour of work. Keep it to five items and explain the ordering.'
      }
    ]
  },
  {
    id: 'email-calendar',
    title: 'Email & Calendar',
    items: [
      {
        id: 'email-draft',
        title: 'Draft a careful email',
        prompt: 'Help me draft an email. Ask for the recipient, the goal, and the tone first, then write it. Remind me that nothing will be sent until an email channel is connected and I approve the send.'
      },
      {
        id: 'email-summarise',
        title: 'Summarise a long thread',
        prompt: 'I will paste an email thread. Summarise the decisions, the open questions, and exactly who owes what to whom, then propose a reply I can edit.'
      },
      {
        id: 'calendar-prepare',
        title: 'Prepare for a meeting',
        prompt: 'Ask me what the meeting is about, then build a short agenda, the three questions I should ask, and the two risks I should raise.'
      },
      {
        id: 'calendar-followups',
        title: 'Turn notes into follow-ups',
        prompt: 'I will paste rough meeting notes. Turn them into a clean list of decisions and follow-up actions with owners, and mark anything that is still ambiguous.'
      }
    ]
  },
  {
    id: 'docs-slides-sheets',
    title: 'Docs, Slides & Sheets',
    items: [
      {
        id: 'docs-summarise',
        title: 'Summarise a document',
        prompt: 'Read a document from my workspace that I will name, then give me a one-paragraph summary, the key decisions it implies, and anything it leaves unanswered.'
      },
      {
        id: 'docs-rewrite',
        title: 'Rewrite for clarity',
        prompt: 'Rewrite a file I will name so it is clearer and shorter without losing meaning. Show me the exact diff you propose and wait for approval before editing.'
      },
      {
        id: 'docs-table',
        title: 'Build a comparison table',
        prompt: 'Help me compare a few options as a Markdown table. Ask for the options and the criteria that matter to me, then produce the table with an honest recommendation.'
      },
      {
        id: 'docs-outline',
        title: 'Outline a document',
        prompt: 'Ask me the audience and the goal, then produce a tight outline with section headings and one line describing what each section must prove.'
      }
    ]
  },
  {
    id: 'autopilot-workflows',
    title: 'Autopilot Workflows',
    items: [
      {
        id: 'autopilot-organise',
        title: 'Organise a messy folder',
        prompt: 'List a folder I will name, propose a folder structure based on what is actually there, and wait for my approval before moving anything. Deletions must go to the trash, never permanent.'
      },
      {
        id: 'autopilot-rename',
        title: 'Rename files by content',
        prompt: 'Read the files in a folder I will name and propose clearer file names based on their contents. Show the full old-to-new mapping and wait for approval.'
      },
      {
        id: 'autopilot-checklist',
        title: 'Turn a task into a checklist',
        prompt: 'Ask me about a task I keep repeating, then write it as a step-by-step checklist that could later become a scheduled job, marking which steps would need my approval.'
      },
      {
        id: 'autopilot-dry-run',
        title: 'Practise a safe dry run',
        prompt: 'Pick a small change in my workspace and walk me through exactly what you would do, which tools you would call, and where I would be asked to approve, without doing any of it yet.'
      }
    ]
  },
  {
    id: 'research-analysis',
    title: 'Heavy Research & Analysis',
    items: [
      {
        id: 'research-question',
        title: 'Research a question',
        prompt: 'Ask me a research question, then explain what you can answer from your own knowledge versus what needs a web search, and be explicit about your confidence.'
      },
      {
        id: 'research-compare',
        title: 'Compare two approaches',
        prompt: 'Compare two technical approaches I will name across correctness, effort, risk, and maintenance, then give a recommendation and state what would change your mind.'
      },
      {
        id: 'research-data',
        title: 'Analyse a data file',
        prompt: 'Read a CSV or JSON file from my workspace that I will name, describe its shape and quality problems, and answer the specific question I ask about it.'
      },
      {
        id: 'research-critique',
        title: 'Critique my reasoning',
        prompt: 'I will describe a plan. Argue against it honestly, list the assumptions it depends on, and tell me the cheapest experiment that would prove me wrong.'
      }
    ]
  },
  {
    id: 'image-video',
    title: 'AI Image & Video',
    items: [
      {
        id: 'media-describe',
        title: 'Understand an image',
        prompt: 'Explain what image understanding needs from my provider setup, which of my configured models support it, and what to do if none of them do.'
      },
      {
        id: 'media-prompt',
        title: 'Write an image prompt',
        prompt: 'Help me write a precise image generation prompt. Ask about subject, style, framing, and mood, then give me two variations and explain the difference.'
      },
      {
        id: 'media-organise',
        title: 'Organise screenshots',
        prompt: 'List my screenshots folder, group the files by date and likely topic from their names, and propose a cleanup plan I can approve.'
      },
      {
        id: 'media-limits',
        title: 'Know the honest limits',
        prompt: 'Tell me plainly which media capabilities are actually working in this app right now and which are still pending, without guessing.'
      }
    ]
  },
  {
    id: 'instant-tools',
    title: 'Instant Websites & Tools',
    items: [
      {
        id: 'tools-scaffold',
        title: 'Scaffold a small tool',
        prompt: 'Help me scaffold a very small script in my workspace. Propose the file, show me the full contents, and wait for approval before writing it.'
      },
      {
        id: 'tools-explain',
        title: 'Explain unfamiliar code',
        prompt: 'Read a file I will name and explain what it does, how data flows through it, and which parts would be risky to change.'
      },
      {
        id: 'tools-test',
        title: 'Run the project checks',
        prompt: 'Find how this project runs its tests, ask me to approve the command, run it, and then explain the failures in plain language.'
      },
      {
        id: 'tools-improve',
        title: 'Make one focused improvement',
        prompt: 'Suggest one small, safe improvement to this project, explain why it matters, and prepare the exact edit for my approval.'
      }
    ]
  }
]

export const TUTORIAL_ITEM_IDS: readonly string[] = TUTORIAL_CATALOG.flatMap((category) =>
  category.items.map((item) => item.id)
)

export function isTutorialItem(itemId: string): boolean {
  return TUTORIAL_ITEM_IDS.includes(itemId)
}

export function buildTutorialState(completions: ReadonlyMap<string, number>): TutorialState {
  const items: TutorialItem[] = []
  const categories = TUTORIAL_CATALOG.map((category) => {
    let completed = 0
    for (const item of category.items) {
      const completedAt = completions.get(item.id) ?? null
      if (completedAt !== null) completed += 1
      items.push({
        id: item.id,
        categoryId: category.id,
        title: item.title,
        prompt: item.prompt,
        completedAt
      })
    }
    return { id: category.id, title: category.title, total: category.items.length, completed }
  })

  return tutorialStateSchema.parse({
    categories,
    items,
    completed: items.filter((item) => item.completedAt !== null).length,
    total: items.length
  })
}
