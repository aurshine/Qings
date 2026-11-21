import { createProjectTools } from '../registry/tool-registry'
import type { AiToolExecutionContext } from '../tools/common/tool-context'
import type { TObject } from 'typebox'
import { AsyncLocalStorage } from 'node:async_hooks'
import path from 'node:path'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import { stageUsage } from '../../../shared/token-usage'
import type { UsageReport } from '../../../shared/ai-contracts'
import type { ProjectModel } from '../models/model-resolver'
import { chatGPTStreamIntent } from '../models/chatgpt-provider'
import { getToolMetadata } from '../registry/tool-metadata'
import { launchPiSubagent } from '../../desktop/pi-subagent-process'
import { getAiResourcesRoot } from '../runtime/runtime-config'
import { bindAgentAccess, type AgentAccess } from './agent-access'
import { resolveProjectPath } from '../../project/project-path-guard'

interface SubagentRuntime {
  root: string; model: ProjectModel; tools: ToolDefinition<TObject>[]
  onUsage: (usage: UsageReport) => void; signal?: AbortSignal
  context: AiToolExecutionContext
  writeQueue: Promise<unknown>
}
const hosts = new AsyncLocalStorage<SubagentRuntime>()
export function bundledAgentsDirectory(): string { return path.join(getAiResourcesRoot(), 'subagents') }

/** Adapter for the official example's spawn boundary; no agent loop lives here. */
export function spawnPi(args: string[], cwd: string, access: AgentAccess) {
  const host = hosts.getStore()
  if (!host) throw new Error('Subagent has no bound project')
  host.signal?.throwIfAborted()
  const resolvedCwd = resolveProjectPath(host.root, path.relative(host.root, path.resolve(cwd)) || '.', { allowRoot: true, expect: 'directory' })
  const modelIndex = args.indexOf('--model'), toolIndex = args.indexOf('--tools')
  const descriptor = host.model.model
  if (modelIndex >= 0 && args[modelIndex + 1] !== `${descriptor.provider}/${descriptor.id}`) throw new Error('子任务仅可使用本轮已绑定的项目模型')
  if (toolIndex < 0) throw new Error('子任务角色未声明工具权限')
  const available = new Set(host.tools.map(tool => tool.name))
  const requested = args[toolIndex + 1].split(',').filter(name => available.has(name))
  // Tool names and per-resource grants are independent maxima, intersected with the parent.
  const childTools = createProjectTools({ ...host.context, rootPath: host.root, signal: host.signal,
    ...bindAgentAccess(access, host.context),
  }, requested)
  const childAvailable = new Map(childTools.map(tool => [tool.name, tool]))
  // Passing filtered-out names to Pi can reactivate same-named built-in tools.
  const childArgs = [...args]
  childArgs[toolIndex + 1] = childTools.map(tool => tool.name).join(',')
  const controllers = new Map<string, AbortController>(), jobs = new Set<Promise<void>>()
  let closed = false
  const track = (job: Promise<void>) => { jobs.add(job); void job.finally(() => jobs.delete(job)).catch(() => {}) }
  return launchPiSubagent(childArgs, resolvedCwd, { model: descriptor, tools: childTools.map(({ name, description, parameters }) => ({ name, description, parameters })) }, (request, reply) => {
    if (request.type === 'cancel') { controllers.get(request.id)?.abort(); return }
    if (closed) return
    const controller = new AbortController(); controllers.set(request.id, controller)
    const cancel = () => controller.abort()
    host.signal?.addEventListener('abort', cancel, { once: true })
    if (host.signal?.aborted) cancel()
    const run = async () => {
      try {
        controller.signal.throwIfAborted()
        if (request.type === 'model') {
          const response = host.model.runtime.streamSimple(descriptor, request.context, {
            ...host.model.options, env: {},
            signal: controller.signal, sessionId: `subagent:${request.id}`, cacheRetention: 'none', maxTokens: request.maxTokens,
            reasoning: request.reasoningEffort === 'off' ? undefined : request.reasoningEffort,
            ...chatGPTStreamIntent(request.reasoningEffort),
          })
          for await (const event of response) reply({ type: 'model-event', id: request.id, event })
          const message = await response.result()
          host.onUsage(stageUsage(message.usage, 'conversation:subagent'))
        } else {
          if (!childAvailable.has(request.name) || !requested.includes(request.name)) throw new Error('子任务请求未授权工具')
          const execute = async () => { controller.signal.throwIfAborted(); return childAvailable.get(request.name)!.execute(request.id, request.args, controller.signal, undefined, undefined!) }
          const write = getToolMetadata(request.name)?.category === 'write'
          const work = write ? host.writeQueue.then(execute) : execute()
          if (write) host.writeQueue = work.catch(() => {})
          const result = await work
          if (result.usage) host.onUsage(stageUsage(result.usage, 'conversation:subagent:tools'))
          reply({ type: 'tool-result', id: request.id, result })
        }
      } catch (error) {
        if (request.type === 'tool') reply({ type: 'tool-result', id: request.id, error: error instanceof Error ? error.message : String(error) })
        else reply({ type: 'model-event', id: request.id, event: { type: 'error', reason: controller.signal.aborted ? 'aborted' : 'error', error: {
          role: 'assistant', api: descriptor.api, provider: descriptor.provider, model: descriptor.id, content: [],
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
          stopReason: controller.signal.aborted ? 'aborted' : 'error', errorMessage: error instanceof Error ? error.message : String(error), timestamp: Date.now(),
        } } })
      } finally { controllers.delete(request.id); host.signal?.removeEventListener('abort', cancel) }
    }
    track(run())
  }, async () => {
    closed = true; for (const controller of controllers.values()) controller.abort()
    await Promise.allSettled([...jobs])
  })
}

/** Bind one invocation; child dispatch may only use this project's model and permissions. */
export function withSubagentRuntime<T>(options: Omit<SubagentRuntime, 'writeQueue'>, run: () => T): T {
  return hosts.run({ ...options, writeQueue: Promise.resolve() }, run)
}
