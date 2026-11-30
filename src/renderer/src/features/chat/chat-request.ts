import type { AiChatParams, AppSettingsState, ChatSession } from '../../global'
import { fallbackTitleFromMessages } from './chat-state'
import { buildUserAiContent } from './chat-state'
import { getModelReasoningSetting } from '../../../../shared/ai-settings'
import type { ReasoningEffort } from '../../../../shared/model-catalog'

export const isChatGPTUsageLimit = (message?: string) => message?.includes('subscription_sharing_usage_limit_exceeded') === true

export const chatFailureMessage = (message?: string) => isChatGPTUsageLimit(message)
  ? 'ChatGPT 用量已达上限，请查看用量'
  : 'AI 回复失败，请重试'

type ModelSelection = Pick<AiChatParams, 'provider' | 'model'>

export function buildChatRequest({ projectPath, model, settings, session, requestId }: {
  projectPath: string
  model: ModelSelection & { thinkingLevels: ReasoningEffort[] }
  settings: AppSettingsState
  session: ChatSession
  requestId: string
}): AiChatParams {
  const isOllama = model.provider === 'ollama'
  const reasoningSetting = getModelReasoningSetting(settings, model.provider, model.model, model.thinkingLevels)
  return {
    provider: model.provider,
    model: model.model,
    projectPath,
    sessionId: session.id,
    sessionTitle: session.title,
    inputMetadata: (() => {
      const user = session.messages.findLast(message => message.role === 'user')!
      return { sourceText: user.bodyParts ? undefined : user.content, resolvedContext: user.resolvedContext,
        images: user.images?.map(({ dataUrl: _data, ...image }) => image), bodyParts: user.bodyParts, attachedImageIds: user.attachedImageIds }
    })(),
    userMessageId: session.messages.findLast(message => message.role === 'user')?.id,
    requestId,
    reasoning_effort: reasoningSetting === 'auto' ? undefined : reasoningSetting,
    timeout: isOllama ? 300_000 : 180_000,
    stream: true,
    systemPromptName: 'main-agent',
    input: { content: buildUserAiContent(session.messages.findLast(message => message.role === 'user')!) },
  }
}

export async function generateSessionTitle(projectPath: string, model: ModelSelection, session: ChatSession): Promise<{ title: string; failed?: boolean }> {
  const userPrompt = session.messages.find(message => message.role === 'user')?.content.trim() ?? ''
  if (!userPrompt) return { title: fallbackTitleFromMessages(session.messages) }
  try {
    const result = await window.electronAPI.aiGenerateChatTitle({
      provider: model.provider, model: model.model, projectPath, userPrompt,
    })
    if (result.success) return { title: result.title }
    console.warn('[Chat] title generation failed:', result.error.message)
  } catch (error) {
    console.warn('[Chat] title generation failed:', error)
  }
  return { title: fallbackTitleFromMessages(session.messages), failed: true }
}
