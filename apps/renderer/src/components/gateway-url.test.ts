import { expect, test } from 'vitest'
import { gatewayProtocol, gatewayUrl } from './gateway-url'

test('distinguishes a bare root from explicit vendor proxy paths',()=>{
  expect(gatewayUrl('https://api.example', 'responses')).toBe('https://api.example/v1/responses')
  expect(gatewayUrl('https://api.example/prefix/v2/', 'messages')).toBe('https://api.example/prefix/v2/messages')
  expect(gatewayProtocol('https://api.example/prefix/v2/messages/')).toBe('messages')
  expect(gatewayUrl('https://api.example/v1/messages','responses')).toBe('https://api.example/v1/responses')
  expect(gatewayUrl('https://api.example/v1/responses','chat/completions')).toBe('https://api.example/v1/chat/completions')
  expect(gatewayUrl('https://api.example/v1','chat/completions')).toBe('https://api.example/v1')
})
