import { lazy } from 'react'

export { ChatExplorer } from './ChatExplorer'
export { useChatNavigation } from './useChatNavigation'

export const ChatDialog = lazy(() => import('./ChatDialog').then(module => ({ default: module.ChatDialog })))
