// Notifications feature barrel (PRD §13.22 + §14.5). Re-exports the pure model (levels,
// batching, grouping, relative time, unread count), the module-level store, and the
// Notification Center view so the Spine bell and Settings pull from one place. Additive;
// not mounted into App.tsx yet. Toasts are the separate §13.21 primitive (primitives/Toast).
export * from './notificationModel'
export {
  subscribeNotifications,
  getNotifications,
  pushNotification,
  markRead,
  markAllRead,
  dismissNotification,
  clearNotifications,
  type NotificationOptions,
} from './notificationStore'
export { NotificationCenter, type NotificationCenterProps } from './NotificationCenter'
