export interface TaskTemplate {
  readonly id: string
  readonly group: string
  readonly title: string
  readonly prompt: string
}

/**
 * Popular task starters. Selecting one only fills the composer, so the user still reviews and
 * sends it. Every prompt asks for a plan and approval before anything destructive or external.
 */
export const TASK_TEMPLATES: readonly TaskTemplate[] = [
  {
    id: 'organize-desktop-by-content',
    group: 'Tidy My Mess',
    title: 'Organize Desktop by Content',
    prompt: 'Look at what is actually on my Desktop, group the files by what they are, and propose a folder plan. Show me the exact moves first and wait for my approval. Anything removed must go to the trash, never a permanent delete.'
  },
  {
    id: 'sort-my-downloads',
    group: 'Tidy My Mess',
    title: 'Sort My Downloads',
    prompt: 'List my Downloads folder and sort it into folders by file type and age. Show me the plan with exact paths before moving anything, and tell me how much space the old files take.'
  },
  {
    id: 'clean-up-old-screenshots',
    group: 'Tidy My Mess',
    title: 'Clean Up Old Screenshots',
    prompt: 'Find screenshots older than 30 days, group them by month, and propose which to archive and which to send to the trash. Never delete anything before I approve the exact list.'
  },
  {
    id: 'email-attachments-merged-pdf',
    group: 'App → App',
    title: 'Email Attachments → Merged PDF',
    prompt: 'Explain exactly what you would need to collect PDF attachments from my email and merge them into one document, tell me which parts are possible right now and which need an email channel connected, and do not pretend anything is done.'
  },
  {
    id: 'browser-article-note',
    group: 'App → App',
    title: 'Browser Article → Note',
    prompt: 'I will give you an article URL. Fetch it, summarise the argument in five bullets with the key numbers, and save the summary as a Markdown note in my workspace after showing me the file contents.'
  },
  {
    id: 'batch-edit-photos',
    group: 'Batch It',
    title: 'Batch Edit Photos',
    prompt: 'List the images in a folder I will name, report their sizes and formats, and propose a batch resize or convert plan. Tell me honestly which steps this app can already run and which need extra tooling.'
  },
  {
    id: 'update-slack-channels',
    group: 'Batch It',
    title: 'Update Slack Channels',
    prompt: 'Draft the message I want to post across several Slack channels and show me the exact recipient list. Remind me that nothing is sent until a Slack channel is connected and I approve each send.'
  },
  {
    id: 'unsubscribe-emails',
    group: 'Batch It',
    title: 'Unsubscribe Emails',
    prompt: 'Explain a safe process for finding newsletters I no longer read and unsubscribing from them, including why you will never click links inside emails automatically and where I stay in control.'
  },
  {
    id: 'rename-files-by-content',
    group: 'Batch It',
    title: 'Rename Files by Content',
    prompt: 'Read the files in a folder I will name and propose clearer names based on what is inside them. Show the complete old-to-new mapping and wait for my approval before renaming anything.'
  },
  {
    id: 'research-spreadsheet',
    group: 'Browse & Collect',
    title: 'Research → Spreadsheet',
    prompt: 'Research a topic I will give you and collect the findings into a CSV in my workspace with one row per source, including the claim, the number, and the link. Show me the table before writing the file.'
  },
  {
    id: 'compare-flight-prices',
    group: 'Browse & Collect',
    title: 'Compare Flight Prices',
    prompt: 'Ask me the route and dates, then explain exactly which sites you would check and what data you would compare. Tell me clearly if web access is not configured yet instead of inventing prices.'
  },
  {
    id: 'grocery-shopping',
    group: 'Browse & Collect',
    title: 'Grocery Shopping',
    prompt: 'Turn the meals I describe into a consolidated shopping list grouped by aisle, note quantities, and save it as a Markdown checklist in my workspace after showing it to me.'
  },
  {
    id: 'price-check',
    group: 'Browse & Collect',
    title: 'Price Check',
    prompt: 'Ask me the product, then check the pages I approve and report the prices you actually saw with their sources and timestamps. Never guess a price, and never complete a purchase.'
  },
  {
    id: 'refactor-in-vs-code',
    group: 'Build & Analyze',
    title: 'Refactor in VS Code',
    prompt: 'Find the code I describe in my workspace, explain how it works today, and propose a focused refactor. Show me the exact edits before applying them and run the project checks afterwards.'
  },
  {
    id: 'data-analysis-in-spreadsheet',
    group: 'Build & Analyze',
    title: 'Data Analysis in Spreadsheet',
    prompt: 'Read a CSV from my workspace that I will name, describe its columns and data quality issues, then answer my specific question with the numbers you actually computed.'
  },
  {
    id: 'fill-job-application',
    group: 'Fill It for Me',
    title: 'Fill Job Application',
    prompt: 'Help me prepare answers for a job application using my own material in the workspace. Draft each answer for review. You must never type into password fields or submit a form on my behalf.'
  },
  {
    id: 'receipts-expense-sheet',
    group: 'Fill It for Me',
    title: 'Receipts → Expense Sheet',
    prompt: 'Go through the receipts in a folder I will name, extract date, vendor, amount, and category, and build an expense CSV. Flag anything unreadable instead of guessing the value.'
  },
  {
    id: 'pdf-invoice-web-form',
    group: 'Fill It for Me',
    title: 'PDF Invoice → Web Form',
    prompt: 'Read an invoice PDF I will name, extract the fields a web form would need, and present them as a checklist I can copy. Explain which parts still require me because form filling needs Computer Use.'
  },
  {
    id: 'screenshot-spreadsheet',
    group: 'See & Extract',
    title: 'Screenshot → Spreadsheet',
    prompt: 'Explain what you need to turn a screenshot of a table into a spreadsheet, tell me whether my configured model supports images, and if it does not, say so plainly instead of guessing the contents.'
  },
  {
    id: 'whiteboard-photo-doc',
    group: 'See & Extract',
    title: 'Whiteboard Photo → Doc',
    prompt: 'Describe how you would turn a whiteboard photo into a structured document, what you would ask me to confirm, and where the risk of misreading handwriting is highest.'
  },
  {
    id: 'compare-two-pdfs',
    group: 'See & Extract',
    title: 'Compare Two PDFs',
    prompt: 'Compare two documents in my workspace that I will name. Report what changed section by section, quote the exact differing lines, and say clearly if a file cannot be read as text.'
  },
  {
    id: 'business-cards-contacts',
    group: 'See & Extract',
    title: 'Business Cards → Contacts',
    prompt: 'Turn the business card details I provide into a clean contacts CSV with name, company, role, email, and phone. Leave any field you are unsure about empty rather than inventing it.'
  }
]

export const TASK_GROUPS: readonly string[] = [...new Set(TASK_TEMPLATES.map((task) => task.group))]

export function tasksInGroup(group: string): readonly TaskTemplate[] {
  return TASK_TEMPLATES.filter((task) => task.group === group)
}
