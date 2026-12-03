/** Named layouts reuse the shared accessible selector and existing per-workspace layout state. */
import { Select } from '../primitives/Select'
import type { CodeLayoutPreset } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { LAYOUT_PRESET_IDS } from './layout-presets'

type LocalizedText = Record<keyof typeof en, string>
const presetLabel = (preset: CodeLayoutPreset, text: LocalizedText): string => {
  switch (preset) {
    case 'default': return text.codeLayoutDefault
    case 'coding': return text.codeLayoutCoding
    case 'desktop': return text.codeLayoutDesktop
    case 'review': return text.codeLayoutReview
    case 'android': return text.codeLayoutAndroid
    case 'flutter': return text.codeLayoutFlutter
    case 'focus': return text.codeLayoutFocus
  }
}
export function CodeLayoutMenu({ text }: { text: LocalizedText }): React.JSX.Element {
  const layoutPreset = useCodeStore(state => state.layoutPreset)
  const applyLayoutPreset = useCodeStore(state => state.applyLayoutPreset)
  const profile = useCodeStore(state => state.profile)
  const presets = LAYOUT_PRESET_IDS.filter(id => id === layoutPreset ||
    (id === 'desktop' ? profile?.hasNative || profile?.hasDotnet :
      id === 'android' ? profile?.hasAndroid : id === 'flutter' ? profile?.hasFlutter : true))
  return <Select className="code-layout-menu" label={text.codeLayoutTitle} variant="toolbar" size="s"
    triggerProps={{ className: 'code-layout-trigger', title: text.codeLayoutNote }} value={layoutPreset ?? ''} placeholder={text.codeLayoutCustom}
    options={presets.map(preset => ({ value: preset, label: presetLabel(preset, text), group: text.codeLayoutPresets }))}
    onValueChange={value => { const preset = LAYOUT_PRESET_IDS.find(preset => preset === value); if (preset) applyLayoutPreset(preset) }} />
}
