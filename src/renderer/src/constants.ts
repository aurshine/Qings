import { DEFAULT_APP_THEME_ID } from '../../shared/app-themes'
export {
  REASONING_EFFORT_LABELS,
  type ReasoningSetting,
} from '../../shared/model-catalog'

export const API_KEY_CHANGED_EVENT = 'qings:api-key-changed';
export const CHAT_SESSIONS_UPDATED_EVENT = 'qings:chat-sessions-updated';

import type { AppSettingsState } from './global';

export const DEFAULTS: AppSettingsState = {
  themeId: DEFAULT_APP_THEME_ID,
  defaultModel: '',
  defaultProvider: 'openai',
  modelThinkingLevels: {},
};
