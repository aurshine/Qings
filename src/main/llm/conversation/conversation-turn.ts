import type { UserMessage } from '@earendil-works/pi-ai'
import type { AiChatParams, ChatStreamChunk, UsageReport } from '../../../shared/ai-contracts'
import type { ResourceChange } from '../../../shared/project-ref'
import { getProjectName } from '../../project/project-ui-state-store'
import { readMemoryForPrompt } from '../../project/memory-service'
import { resolveClientConfig } from '../models/model-resolver'
import { buildRootPrompt } from '../prompt-composer'
import { ProjectSkillResources } from '../registry/skill-registry'
import { createProjectTools } from '../registry/tool-registry'
import type { AiToolExecutionContext } from '../tools/common/tool-context'
import { createSubagentTool } from '../tools/subagent'
import type { ConversationSession } from './conversation-session'

interface PrepareTurnOptions {
  params: AiChatParams
  input: UserMessage
  onFilesCommitted: NonNullable<AiToolExecutionContext['onFilesCommitted']>
  signal: AbortSignal
  onResourceChange: (change: ResourceChange) => void
  onUsage: (usage: UsageReport) => void
}

/** Resolve the project inputs before opening a stream, then bind tools for execution. */
export async function prepareConversationTurn(session: ConversationSession, options: PrepareTurnOptions) {
  const { params, input, onFilesCommitted, signal, onResourceChange, onUsage } = options
  signal.throwIfAborted()
  const root = session.root
  const model = await resolveClientConfig(root, params)
  const context: AiToolExecutionContext = {
    rootPath: root,
    onFilesCommitted,
    memoryAccess: 'write',
    resourceAccess: { workspace: 'write', plot: 'write', skills: 'write' },
    sendResourceChanged: onResourceChange,
  }
  const tools = createProjectTools(context)
  const prompt = await session.resolvePrompt(async () => {
    const currentProjectName = getProjectName(root)
    const { value: creativeMemory, change } = await readMemoryForPrompt(root, signal)
    if (change) {
      try { onResourceChange(change) }
      catch { /* The restored declaration is already durable. */ }
    }
    const text = await buildRootPrompt(params.systemPromptName, { currentProjectName, creativeMemory })
    const resources = await ProjectSkillResources.load(root, tools.some(tool => tool.name === 'read'))
    signal.throwIfAborted()
    return { text, skills: resources.getSessionSkills() }
  })
  signal.throwIfAborted()
  return (onChunk?: (chunk: ChatStreamChunk) => void) => {
    return session.runTurn({ model, prompt, input, tools, signal, onChunk, onUsage,
      createDelegation: reportUsage => createSubagentTool({ context, root, model, tools, onUsage: reportUsage }),
    })
  }
}
