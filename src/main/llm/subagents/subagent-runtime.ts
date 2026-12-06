import { createProjectTools } from '../registry/tool-registry'
import type { AiToolExecutionContext } from '../tools/common/tool-context'
import type { TObject } from 'typebox'
import { AsyncLocalStorage } from 'node:async_hooks'
import path from 'node:path'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import { emptyUsage, stageUsage } from '../../../shared/token-usage'
import type { UsageReport } from '../../../shared/ai-contracts'
import type { ProjectModelRef } from '../../../shared/model-catalog'
import type { AssistantMessage } from '@earendil-works/pi-ai'
import type { ProjectModel } from '../models/model-resolver'
import { createAuxiliaryModelRouter } from '../models/auxiliary-model-router'
import { chatGPTStreamIntent } from '../models/chatgpt-provider'
import { getToolMetadata } from '../registry/tool-metadata'
import { launchPiSubagent } from '../../desktop/pi-subagent-process'
import { getAiResourcesRoot } from '../runtime/runtime-config'
import { bindAgentAccess, type AgentAccess } from './agent-access'
import { resolveProjectPath } from '../../project/project-path-guard'

interface SubagentRuntime {
  root: string; model: ProjectModel; tools: ToolDefinition<TObject>[]
  onUsage: (usage: UsageReport, model: ProjectModelRef) => void; signal?: AbortSignal
  context: AiToolExecutionContext
  writeQueue: Promise<unknown>
}
const hosts = new AsyncLocalStorage<SubagentRuntime>()
export function bundledAgentsDirectory(): string { return path.join(getAiResourcesRoot(), 'subagents') }

/** Adapter for the official example's spawn boundary; no agent loop lives here. */
export async function spawnPi(args: string[], cwd: string, access: AgentAccess, onModelAttempt: (model: ProjectModelRef) => void) {
  const host = hosts.getStore()
  if (!host) throw new Error('Subagent has no bound project')
  host.signal?.throwIfAborted()
  const resolvedCwd = resolveProjectPath(host.root, path.relative(host.root, path.resolve(cwd)) || '.', { allowRoot: true, expect: 'directory' })
  const modelIndex = args.indexOf('--model'), toolIndex = args.indexOf('--tools')
  const primary = host.model.model
  if (modelIndex >= 0 && args[modelIndex + 1] !== `${primary.provider}/${primary.id}`) throw new Error('子任务仅可使用本轮已绑定的项目模型')
  if (toolIndex < 0) throw new Error('子任务角色未声明工具权限')
  const route = createAuxiliaryModelRouter(host.root, { provider: primary.provider, model: primary.id }, {}, host.model)
  const initialModel = await route.resolve(host.signal)
  const descriptor = initialModel.model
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
  if (modelIndex >= 0) childArgs[modelIndex + 1] = `${descriptor.provider}/${descriptor.id}`
  else childArgs.splice(-1, 0, '--model', `${descriptor.provider}/${descriptor.id}`)
  if (initialModel !== host.model) {
    const thinkingIndex = childArgs.indexOf('--thinking')
    if (thinkingIndex >= 0) childArgs.splice(thinkingIndex, 2)
    if (initialModel.reasoningEffort) childArgs.splice(-1, 0, '--thinking', initialModel.reasoningEffort)
  }
  const controllers = new Map<string, AbortController>(), jobs = new Set<Promise<void>>()
  let closed = false
  let activeModel: ProjectModelRef = { provider: descriptor.provider, model: descriptor.id }
  const track = (job: Promise<void>) => { jobs.add(job); void job.finally(() => jobs.delete(job)).catch(() => {}) }
  return launchPiSubagent(childArgs, resolvedCwd, { model: descriptor, tools: childTools.map(({ name, description, parameters }) => ({ name, description, parameters })) }, (request, reply) => {
    if (request.type === 'cancel') { controllers.get(request.id)?.abort(); return }
    if (closed) return
    const controller = new AbortController(); controllers.set(request.id, controller)
    const cancel = () => controller.abort()
    host.signal?.addEventListener('abort', cancel, { once: true })
    if (host.signal?.aborted) cancel()
    const run = async () => {
      let failedMessage: AssistantMessage | undefined
      try {
        controller.signal.throwIfAborted()
        if (request.type === 'model') {
          const message = await route.run(async (config, signal) => {
            failedMessage = undefined
            const model = config.model
            const reasoning = config === initialModel ? request.reasoningEffort ?? config.reasoningEffort : config.reasoningEffort
            const identity = { provider: model.provider, model: model.id }
            onModelAttempt(identity)
            const response = config.runtime.streamSimple(model, request.context, {
              ...config.options, env: {}, signal, maxRetries: 0,
              timeoutMs: config.options.timeoutMs ?? host.model.options.timeoutMs,
              sessionId: `subagent:${request.id}`, cacheRetention: 'none', maxTokens: request.maxTokens,
              reasoning: reasoning === 'off' ? undefined : reasoning, ...chatGPTStreamIntent(reasoning),
            })
            // Let Pi read transport deltas, but pass only the final attempt to the child.
            for await (const _ of response) { /* Drain the event queue. */ }
            const result = await response.result()
            activeModel = identity
            host.onUsage(stageUsage(result.usage, 'conversation:subagent'), activeModel)
            if (result.stopReason === 'error' || result.stopReason === 'aborted' || result.stopReason === 'pending') {
              failedMessage = result.stopReason === 'pending' ? undefined : result
              throw new Error(result.errorMessage ?? '子任务模型请求失败')
            }
            return { result, reason: result.stopReason }
          }, controller.signal)
          reply({ type: 'model-event', id: request.id, event: { type: 'done', reason: message.reason, message: message.result } })
        } else {
          if (!childAvailable.has(request.name) || !requested.includes(request.name)) throw new Error('子任务请求未授权工具')
          const execute = async () => { controller.signal.throwIfAborted(); return childAvailable.get(request.name)!.execute(request.id, request.args, controller.signal, undefined, undefined!) }
          const write = getToolMetadata(request.name)?.category === 'write'
          const work = write ? host.writeQueue.then(execute) : execute()
          if (write) host.writeQueue = work.catch(() => {})
          const result = await work
          if (result.usage) host.onUsage(stageUsage(result.usage, 'conversation:subagent:tools'), activeModel)
          reply({ type: 'tool-result', id: request.id, result })
        }
      } catch (error) {
        if (request.type === 'tool') reply({ type: 'tool-result', id: request.id, error: error instanceof Error ? error.message : String(error) })
        else reply({ type: 'model-event', id: request.id, event: { type: 'error', reason: controller.signal.aborted ? 'aborted' : 'error', error: failedMessage ?? {
          role: 'assistant', api: descriptor.api, provider: descriptor.provider, model: descriptor.id, content: [],
          usage: emptyUsage(),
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
