/**
 * Session J — real extension output channels for the bottom panel.
 *
 * The main-process extension host owns the buffers; this store mirrors its
 * create/append/clear/show/hide/dispose events for one window and hydrates a
 * fresh renderer from `outputState()`. It never invents a channel.
 */

import type { ExtensionOutputEvent } from '@openassist/shared-contracts'
import { create } from 'zustand'
import { useCodeStore } from './code-store'

export interface OutputChannelState {
  readonly id: string
  readonly extensionId: string
  readonly name: string
  readonly text: string
}

interface OutputStore {
  channels: Readonly<Record<string, OutputChannelState>>
  order: readonly string[]
  activeId: string | null
  hydrate: () => Promise<void>
  select: (id: string) => void
  handleEvent: (event: ExtensionOutputEvent) => void
  start: () => () => void
  reset: () => void
}

const MAX_CHARS = 256 * 1024
const MAX_LINES = 2_000
const MAX_CHANNELS = 40
const TRUNCATED = '[earlier output truncated]\n'

let unsubscribe: (() => void) | null = null
let hydrated = false

const trim = (text: string): string => {
  let body = text.startsWith(TRUNCATED) ? text.slice(TRUNCATED.length) : text
  let truncated = body !== text
  const lines = body.split('\n')
  if (lines.length > MAX_LINES) {
    body = lines.slice(lines.length - MAX_LINES).join('\n')
    truncated = true
  }
  if (body.length > MAX_CHARS) {
    body = body.slice(body.length - MAX_CHARS)
    truncated = true
  }
  return truncated ? `${TRUNCATED}${body}` : body
}

export const useOutputStore = create<OutputStore>((set, get) => {
  const focus = (id: string): void => {
    const code = useCodeStore.getState()
    if (code.bottomCollapsed) code.toggleBottom()
    code.setBottomTab('output')
    set({ activeId: id })
  }

  return {
    channels: {},
    order: [],
    activeId: null,

    hydrate: async () => {
      if (hydrated) return
      hydrated = true
      const result = await window.desktopApi.extensions.outputState().catch(() => null)
      if (result === null || !result.ok) return
      const channels: Record<string, OutputChannelState> = {}
      const order: string[] = []
      const current = get().channels
      for (const channel of result.data.channels.slice(0, MAX_CHANNELS)) {
        const snapshot = channel.lines.join('')
        const live = current[channel.id]?.text
        channels[channel.id] = {
          id: channel.id,
          extensionId: channel.extensionId,
          name: channel.name,
          text: live !== undefined && live.length >= snapshot.length ? live : trim(snapshot)
        }
        order.push(channel.id)
      }
      set({ channels, order, activeId: get().activeId ?? order[0] ?? null })
    },

    select: (id) => {
      if (get().channels[id] === undefined) return
      focus(id)
    },

    handleEvent: (event) => {
      if (event.type === 'created') {
        set((state) => ({
          channels: {
            ...state.channels,
            [event.channel.id]: {
              id: event.channel.id,
              extensionId: event.channel.extensionId,
              name: event.channel.name,
              text: state.channels[event.channel.id]?.text ?? ''
            }
          },
          order: state.order.includes(event.channel.id) ? state.order : [...state.order, event.channel.id].slice(-MAX_CHANNELS),
          activeId: state.activeId ?? event.channel.id
        }))
        return
      }
      if (event.type === 'disposed') {
        set((state) => {
          const channels = { ...state.channels }
          delete channels[event.channelId]
          const order = state.order.filter((id) => id !== event.channelId)
          return { channels, order, activeId: state.activeId === event.channelId ? order[0] ?? null : state.activeId }
        })
        return
      }
      if (event.type === 'show') {
        if (get().channels[event.channelId] !== undefined) focus(event.channelId)
        return
      }
      if (event.type === 'hide') {
        if (get().activeId !== event.channelId) return
        const code = useCodeStore.getState()
        if (!code.bottomCollapsed) code.toggleBottom()
        return
      }
      const channel = get().channels[event.channelId]
      if (channel === undefined) return
      if (event.type === 'clear') {
        set((state) => ({ channels: { ...state.channels, [event.channelId]: { ...channel, text: '' } } }))
        return
      }
      if (event.type === 'append') {
        set((state) => ({
          channels: {
            ...state.channels,
            [event.channelId]: { ...channel, text: trim(`${channel.text}${event.text}`) }
          }
        }))
      }
    },

    start: () => {
      if (unsubscribe !== null) return unsubscribe
      const stop = window.desktopApi.extensions.onOutputEvent((event) => get().handleEvent(event))
      unsubscribe = () => {
        stop()
        unsubscribe = null
      }
      void get().hydrate()
      return unsubscribe
    },

    reset: () => {
      hydrated = false
      set({ channels: {}, order: [], activeId: null })
    }
  }
})
