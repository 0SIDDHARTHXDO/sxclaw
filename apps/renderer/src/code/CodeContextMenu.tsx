/** Explorer/editor context actions share the application's floating menu and keyboard behavior. */
import { Menu } from '../primitives/Menu'

export interface CodeMenuItem {
  readonly id: string
  readonly label: string
  readonly danger?: boolean
  readonly disabled?: boolean
}
interface CodeContextMenuProps {
  readonly x: number
  readonly y: number
  readonly items: readonly CodeMenuItem[]
  readonly onAction: (id: string) => void
  readonly onClose: () => void
}
export function CodeContextMenu({ x, y, items, onAction, onClose }: CodeContextMenuProps): React.JSX.Element {
  return <Menu open at={{ x, y }} onClose={onClose} minWidth={220}
    items={items.map(item => ({ id: item.id, label: item.label, destructive: item.danger === true,
      disabled: item.disabled === true, onSelect: () => onAction(item.id) }))} />
}
