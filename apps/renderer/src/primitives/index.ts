// Public surface of the Aperture primitives (PRD §13). Components and their pure
// models are exported here; consumers import from '@renderer/primitives'.
export {
  BUTTON_SIZE,
  ICON_BUTTON_SIZE,
  FIELD_SIZE,
  MIN_HIT_TARGET,
  type ButtonSize,
  type IconButtonSize,
  type FieldSize,
  hitSlop,
  disabledProps,
  travellingSegment,
} from './interaction'
export { Kbd, type KbdProps } from './Kbd'
export { Button, type ButtonProps, type ButtonVariant } from './Button'
export { IconButton, type IconButtonProps, type IconButtonVariant } from './IconButton'
export { TextField, type TextFieldProps, type FieldVariant } from './TextField'
export { fieldAria, type FieldAria, type FieldParts } from './fieldModel'
export {
  type KbdPlatform,
  formatKey,
  parseShortcut,
  detectKbdPlatform,
} from './kbdModel'
export {
  type MenuItemKind,
  type MenuItemModel,
  isFocusable,
  nextEnabledIndex,
  edgeIndex,
  typeAheadIndex,
  flipPlacement,
  type FlipInput,
} from './menuModel'
export { Menu, type MenuItem, type MenuProps } from './Menu'
export { Select, type SelectOption, type SelectProps } from './Select'
export { Tabs, type TabItem, type TabsProps } from './Tabs'
export { computeVisibleCount, rowWidth } from './tabsModel'
export {
  Progress,
  type ProgressProps,
  type ProgressState,
  type ProgressType,
  type TickCount,
  type DialSize,
} from './Progress'
export { clampFraction, filledTicks, dialArc, type DialArc } from './progressModel'
export { Toaster, toast } from './Toast'
export {
  type ToastEntry,
  type ToastAction,
  type ToastOptions,
  pushToast,
  dismissToast,
  clearToasts,
  subscribeToasts,
  getToasts,
} from './toastStore'
export { toastDuration, visibleToasts, MAX_VISIBLE, type ToastKind } from './toastModel'
export { Modal, type ModalProps, ConfirmDialog, type ConfirmDialogProps } from './Modal'
export {
  MODAL_WIDTH,
  type ModalSize,
  type InitialFocus,
  initialFocusTarget,
  confirmWordMatches,
  FOCUSABLE_SELECTOR,
} from './modalModel'
export { Tooltip, type TooltipProps } from './Tooltip'
export {
  positionTooltip,
  TOOLTIP_GAP,
  TOOLTIP_MAX_WIDTH,
  TOOLTIP_HIDE_MS,
  TOOLTIP_SHOW_MS,
  type TooltipSide,
  type TooltipPosition,
  type Rect,
  type Size,
} from './tooltipModel'
export { Chip, type ChipProps, type ChipVariant, ChipGroup, type ChipGroupProps } from './Chip'
export {
  removeChipLabel,
  splitChipOverflow,
  focusAfterRemove,
  CHIP_ADD_MS,
  CHIP_REMOVE_MS,
  type ChipOverflow,
} from './chipModel'
export { Toggle, type ToggleProps } from './Toggle'
export { Checkbox, type CheckboxProps } from './Checkbox'
export { Radio, type RadioProps, RadioGroup, type RadioGroupProps, type RadioOption } from './Radio'
export { Slider, type SliderProps } from './Slider'
export {
  type SliderRange,
  clampToRange,
  snapToStep,
  normalizeSliderValue,
  sliderPercent,
  sliderKeyToValue,
  valueFromPointer,
  sliderTicks,
} from './sliderModel'
export { Table, type TableProps, type TableColumn } from './Table'
export {
  type SortDirection,
  type SortState,
  type SelectionSummary,
  type VirtualWindow,
  MIN_COLUMN_WIDTH,
  VIRTUALIZE_THRESHOLD,
  cycleSort,
  ariaSort,
  compareCells,
  sortRows,
  selectionSummary,
  toggleSelection,
  toggleAll,
  clampColumnWidth,
  resizeColumn,
  shouldVirtualize,
  virtualWindow,
} from './tableModel'
export {
  EmptyState,
  type EmptyStateProps,
  type EmptyStateAction,
  type EmptyStateSuggestion,
} from './EmptyState'
export {
  ErrorPanel,
  type ErrorPanelProps,
  type ErrorPanelAction,
  type ErrorPanelLabels,
} from './ErrorPanel'
export {
  errorRole,
  backoffDelay,
  canAutoRetry,
  retryCountdownLabel,
  formatErrorDetails,
  initAutoRetry,
  tickAutoRetry,
  retryFailed,
  RETRY_BACKOFF_SECONDS,
  type ErrorPanelVariant,
  type ErrorCause,
  type ErrorDetails,
  type AutoRetryState,
} from './errorPanelModel'
