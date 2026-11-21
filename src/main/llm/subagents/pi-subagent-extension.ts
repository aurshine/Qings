import { randomUUID } from 'node:crypto'
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai'
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import type { SubagentInit, SubagentReply, SubagentRequest } from './protocol'

// Only transport and domain-tool I/O cross the Electron boundary. Pi runs the agent.
export default function (pi: ExtensionAPI) {
  pi.on('before_agent_start', event => { event.systemPromptOptions.cwd = '/' })
  const init = (globalThis as Record<string, unknown>).__qingSubagentInit as SubagentInit
  if (!init) throw new Error('Subagent requires its Qings host')
  const port = (process as typeof process & { parentPort: {
    on(event: string, callback: (event: { data: SubagentReply }) => void): void
    postMessage(data: SubagentRequest): void
  } }).parentPort
  const pending = new Map<string, (reply: SubagentReply) => void>()
  port.on('message', event => pending.get(event.data.id)?.(event.data))
  pi.registerProvider({
    id: init.model.provider, name: 'Qings project transport',
    auth: { apiKey: { name: 'Bound project credentials', resolve: async () => ({ auth: { apiKey: 'bound' } }) } },
    getModels: () => [init.model],
    stream: (_model, context, options) => stream(context, options),
    streamSimple: (_model, context, options) => stream(context, options),
  })
  function stream(context: import('@earendil-works/pi-ai').Context, options?: Pick<import('@earendil-works/pi-ai').SimpleStreamOptions, 'signal' | 'maxTokens' | 'reasoning'>) {
    const id = randomUUID(), output = createAssistantMessageEventStream()
    const cancel = () => port.postMessage({ type: 'cancel', id })
    pending.set(id, reply => {
      if (reply.type !== 'model-event') return
      output.push(reply.event)
      if (reply.event.type === 'done' || reply.event.type === 'error') {
        output.end(reply.event.type === 'done' ? reply.event.message : reply.event.error)
        pending.delete(id); options?.signal?.removeEventListener('abort', cancel)
      }
    })
    options?.signal?.addEventListener('abort', cancel, { once: true })
    port.postMessage({ type: 'model', id, context, maxTokens: options?.maxTokens, reasoningEffort: options?.reasoning })
    if (options?.signal?.aborted) cancel()
    return output
  }
  for (const tool of init.tools) pi.registerTool({
    name: tool.name, label: tool.name, description: tool.description, parameters: tool.parameters,
    execute: async (_toolCallId, args, signal) => {
      const id = randomUUID()
      signal?.throwIfAborted()
      return new Promise<import('@earendil-works/pi-agent-core').AgentToolResult<unknown>>((resolve, reject) => {
        pending.set(id, reply => {
          if (reply.type !== 'tool-result') return
          pending.delete(id)
          if (reply.error) reject(new Error(reply.error))
          else if (reply.result) resolve(reply.result)
          else reject(new Error('Subagent host returned no tool result'))
        })
        port.postMessage({ type: 'tool', id, name: tool.name, args })
      })
    },
  })
}
