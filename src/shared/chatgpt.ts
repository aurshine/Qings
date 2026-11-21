export const CHATGPT_PROVIDER_ID = 'chatgpt'
export const CHATGPT_API_URL = 'https://api.openai.com/v1'

interface ChatGPTAccountView {
  id: string
  label: string
  email?: string
  connected: boolean
  sharing: boolean
}
export interface ChatGPTStateView {
  accounts: ChatGPTAccountView[]
  activeAccountId?: string
  firstPlanUse?: boolean
}
