import { expect, it, vi } from 'vitest'
import { prepareTeam } from './operator-team'
import type { TeamModel } from './team-workers'

interface Request {
  model: string
  messages: { role: string; content: string }[]
  signal: AbortSignal
}
function fixture(answer: (prompt: string) => Promise<string>) {
  const streamChat = vi.fn(async function* (request: Request) {
    const text = await answer(request.messages[0]!.content)
    yield { type: 'text_delta', text: text.slice(0, 5) }
    yield { type: 'text_delta', text: text.slice(5) }
    yield { type: 'finish', reason: 'stop' }
  })
  const selected = { model: 'local-model', adapter: { streamChat } } as unknown as TeamModel
  return { selected, streamChat }
}

it('consults both roles concurrently on one model without giving them tools or desktop data', async () => {
  let release!: () => void
  const barrier = new Promise<void>((resolve) => {
    release = resolve
  })
  const { selected, streamChat } = fixture(async (prompt) => {
    await barrier
    return JSON.stringify({ notes: [prompt.includes('Planner') ? 'Read notes' : 'Check sources'] })
  })
  const publish = vi.fn()
  const result = prepareTeam(selected, 'Review a draft', true, new AbortController().signal, publish)
  expect(streamChat).toHaveBeenCalledTimes(2)
  for (const [call] of streamChat.mock.calls) {
    expect(call.model).toBe('local-model')
    expect(call).not.toHaveProperty('tools')
    expect(call.messages).toEqual([
      { role: 'system', content: expect.stringContaining('Only public research') },
      { role: 'user', content: 'Review a draft' }
    ])
  }
  release()
  expect(await result).toEqual(['Planner · Read notes', 'Reviewer · Check sources'])
  expect(publish.mock.calls[0]![0].map((a: { status: string }) => a.status)).toEqual(['working', 'working'])
  expect(publish.mock.calls.at(-1)![0].map((a: { status: string }) => a.status)).toEqual(['ready', 'ready'])
})

it('keeps the valid plan when the other role returns a tool call or invalid notes', async () => {
  const { selected } = fixture(async (prompt) =>
    prompt.includes('Planner') ? '{"notes":["Check the document"]}' : '{"notes":["Ready"],"tool":"click"}'
  )
  const publish = vi.fn()
  expect(await prepareTeam(selected, 'Check', false, new AbortController().signal, publish)).toEqual([
    'Planner · Check the document'
  ])
  expect(publish.mock.calls.at(-1)![0][1]).toMatchObject({ status: 'unavailable', notes: [] })
})

it('returns control to the operator if a provider hangs and ignores cancellation', async () => {
  const { selected } = fixture(() => new Promise(() => {}))
  const publish = vi.fn()
  expect(await prepareTeam(selected, 'Review', false, new AbortController().signal, publish, 30)).toEqual([])
  expect(publish.mock.calls.at(-1)![0].every((a: { status: string }) => a.status === 'unavailable')).toBe(
    true
  )
})

it('stopping the task cancels both requests without handing off to the operator', async () => {
  const { selected, streamChat } = fixture(() => new Promise(() => {}))
  const publish = vi.fn()
  const controller = new AbortController()
  const result = prepareTeam(selected, 'Review', false, controller.signal, publish)
  controller.abort()
  await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  expect(publish).toHaveBeenCalledTimes(1)
  expect(streamChat.mock.calls.every(([request]) => request.signal.aborted)).toBe(true)
})
