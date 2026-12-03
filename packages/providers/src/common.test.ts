import { describe, expect, it } from 'vitest'
import { AdapterError } from './errors'
import {
  assertApiKey,
  parseJsonResponse,
  parseOpenAiModels,
  systemText,
  textContent,
  trimBaseUrl
} from './common'
import type { ChatMessage, ContentPart } from './types'

function catchError(fn: () => unknown): unknown {
  try {
    fn()
    return undefined
  } catch (error) {
    return error
  }
}

async function catchAsync(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
    return undefined
  } catch (error) {
    return error
  }
}

describe('trimBaseUrl', () => {
  it('removes a single trailing slash', () => {
    expect(trimBaseUrl('https://api.test/v1/')).toBe('https://api.test/v1')
  })

  it('removes multiple trailing slashes', () => {
    expect(trimBaseUrl('https://api.test///')).toBe('https://api.test')
  })

  it('leaves a url without a trailing slash unchanged', () => {
    expect(trimBaseUrl('https://api.test/v1')).toBe('https://api.test/v1')
  })

  it('strips only the trailing slash and keeps internal separators', () => {
    expect(trimBaseUrl('https://api.test/a/b/')).toBe('https://api.test/a/b')
  })

  it('returns an empty string unchanged', () => {
    expect(trimBaseUrl('')).toBe('')
  })
})

describe('textContent', () => {
  it('returns a plain string unchanged', () => {
    expect(textContent('hello')).toBe('hello')
  })

  it('joins text parts with a newline', () => {
    const parts: ContentPart[] = [
      { type: 'text', text: 'a' },
      { type: 'text', text: 'b' }
    ]
    expect(textContent(parts)).toBe('a\nb')
  })

  it('filters out non-text parts before joining', () => {
    const parts: ContentPart[] = [
      { type: 'text', text: 'keep' },
      { type: 'image', mediaType: 'image/png', data: 'xxxx' }
    ]
    expect(textContent(parts)).toBe('keep')
  })

  it('returns an empty string when there are no text parts', () => {
    const parts: ContentPart[] = [{ type: 'image', mediaType: 'image/png', data: 'x' }]
    expect(textContent(parts)).toBe('')
  })
})

describe('assertApiKey', () => {
  it('returns the key when present', () => {
    expect(assertApiKey('sk-123', 'OpenAI')).toBe('sk-123')
  })

  it('throws CONFIGURATION_ERROR naming the provider when the key is undefined', () => {
    const error = catchError(() => assertApiKey(undefined, 'OpenAI'))
    expect(error).toBeInstanceOf(AdapterError)
    expect((error as AdapterError).code).toBe('CONFIGURATION_ERROR')
    expect((error as AdapterError).message).toBe('OpenAI API key is required')
  })

  it('throws CONFIGURATION_ERROR when the key is an empty string', () => {
    const error = catchError(() => assertApiKey('', 'Anthropic'))
    expect((error as AdapterError).code).toBe('CONFIGURATION_ERROR')
    expect((error as AdapterError).message).toBe('Anthropic API key is required')
  })
})
describe('parseJsonResponse', () => {
  it('resolves the parsed body for valid JSON', async () => {
    expect(await parseJsonResponse(new Response('{"a":1}'))).toEqual({ a: 1 })
  })

  it('throws INVALID_RESPONSE for a non-JSON body', async () => {
    const error = await catchAsync(parseJsonResponse(new Response('not json')))
    expect(error).toBeInstanceOf(AdapterError)
    expect((error as AdapterError).code).toBe('INVALID_RESPONSE')
  })
})

describe('parseOpenAiModels', () => {
  it('maps a data array to id and name', () => {
    expect(parseOpenAiModels({ data: [{ id: 'gpt-4' }, { id: 'gpt-3.5' }] })).toEqual([
      { id: 'gpt-4', name: 'gpt-4' },
      { id: 'gpt-3.5', name: 'gpt-3.5' }
    ])
  })

  it('preserves declared context and capabilities without guessing from names', () => {
    expect(parseOpenAiModels({ data: [{ id: 'exact/id', name: 'Readable Model', context_length: 32768, capabilities: ['tools', 'vision'] }, { id: 'unknown-thinking-model', context_length: 'huge' }] })).toEqual([
      { id: 'exact/id', name: 'Readable Model', contextWindow: 32768, capabilities: ['tools', 'vision'] },
      { id: 'unknown-thinking-model', name: 'unknown-thinking-model' }
    ])
  })

  it('sets ownedBy from a string owned_by field', () => {
    expect(parseOpenAiModels({ data: [{ id: 'm', owned_by: 'acme' }] })).toEqual([
      { id: 'm', name: 'm', ownedBy: 'acme' }
    ])
  })

  it('omits ownedBy when owned_by is not a string', () => {
    expect(parseOpenAiModels({ data: [{ id: 'm', owned_by: 42 }] })).toEqual([{ id: 'm', name: 'm' }])
  })

  it('returns an empty array for empty data', () => {
    expect(parseOpenAiModels({ data: [] })).toEqual([])
  })

  it('throws INVALID_RESPONSE when the value is not a record', () => {
    const error = catchError(() => parseOpenAiModels([{ id: 'm' }]))
    expect((error as AdapterError).code).toBe('INVALID_RESPONSE')
  })

  it('throws INVALID_RESPONSE when data is not an array', () => {
    const error = catchError(() => parseOpenAiModels({ data: 'nope' }))
    expect((error as AdapterError).code).toBe('INVALID_RESPONSE')
  })

  it('throws INVALID_RESPONSE when an entry has no string id', () => {
    const error = catchError(() => parseOpenAiModels({ data: [{ id: 5 }] }))
    expect((error as AdapterError).code).toBe('INVALID_RESPONSE')
  })
})

describe('systemText', () => {
  it('joins system message texts with a blank line and ignores other roles', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'one' },
      { role: 'user', content: 'ignored' },
      { role: 'system', content: 'two' }
    ]
    expect(systemText(messages)).toBe('one\n\ntwo')
  })

  it('applies textContent to structured system content', () => {
    const messages: ChatMessage[] = [{ role: 'system', content: [{ type: 'text', text: 'sys' }] }]
    expect(systemText(messages)).toBe('sys')
  })

  it('returns undefined when there are no system messages', () => {
    expect(systemText([{ role: 'user', content: 'hi' }])).toBeUndefined()
  })

  it('returns undefined when the only system message is empty', () => {
    expect(systemText([{ role: 'system', content: '' }])).toBeUndefined()
  })
})
