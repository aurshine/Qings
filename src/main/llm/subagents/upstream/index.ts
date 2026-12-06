import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import type { AgentSessionEvent, ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { withFileMutationQueue } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'
import { spawnPi } from '../subagent-runtime'
import { discoverAgents, formatAgentList, type AgentConfig } from './agents'
import { recordSubagentTool } from '../subagent-trace'
import type { SubagentStep } from '../../../../shared/app-contracts'
import type { SubagentTrace, SubagentUpdate } from '../../../../shared/tool-result'

interface SubagentResult {
  status: 'completed' | 'failed' | 'cancelled'
  exitCode: number
  stderr: string
  trace: SubagentTrace
  lastText: string
  latestNonEmptyText: string
  stopReason?: string
  errorMessage?: string
}

async function writePrompt(agent: AgentConfig): Promise<{ directory: string; filePath: string }> {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'qings-subagent-prompt-'))
  const filePath = path.join(directory, 'system.md')
  await withFileMutationQueue(filePath, () => fs.promises.writeFile(filePath, agent.systemPrompt, { encoding: 'utf8', mode: 0o600 }))
  return { directory, filePath }
}

async function runAgent(agent: AgentConfig, task: string, cwd: string, model: string | undefined, thinking: string | undefined,
  signal: AbortSignal | undefined, onUpdate: ((result: AgentToolResult<SubagentUpdate>) => void) | undefined): Promise<SubagentResult> {
  const prompt = await writePrompt(agent)
  const result: SubagentResult = {
    status: 'completed',
    exitCode: 0,
    stderr: '',
    trace: { steps: [], reads: [] },
    lastText: '',
    latestNonEmptyText: '',
  }
  const args = ['--mode', 'json', '-p', '--no-session', '--system-prompt', prompt.filePath, '--tools', agent.tools.join(',')]
  if (model) args.push('--model', model)
  if (thinking) args.push('--thinking', thinking)
  args.push(`任务：${task}`)
  let cancelled = false
  try {
    const process = await spawnPi(args, cwd, agent.access, model => {
      const previous = result.trace.model
      if (previous?.provider === model.provider && previous.model === model.model) return
      result.trace.model = model
      onUpdate?.({ content: [], details: { subagentModel: model } })
    })
    result.exitCode = await new Promise<number>(resolve => {
      // Node's stream decoder carries incomplete UTF-8 characters between chunks.
      process.stdout.setEncoding('utf8')
      process.stderr.setEncoding('utf8')
      let buffer = ''
      const publish = (step: SubagentStep) => onUpdate?.({ content: [], details: { subagentStep: step } })
      let pendingNote = ''
      const publishNote = () => {
        if (!pendingNote.trim()) return
        const step: SubagentStep = { role: 'assistant', id: 'note:' + result.trace.steps.length, content: pendingNote }
        pendingNote = ''
        result.trace.steps.push(step)
        publish(step)
      }
      const processLine = (line: string) => {
        if (!line.trim()) return
        let event: AgentSessionEvent
        try { event = JSON.parse(line) as typeof event } catch { return }
        if (event.type === 'message_end' && event.message.role === 'assistant') {
          publishNote()
          const { content, stopReason, errorMessage } = event.message
          result.lastText = content.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n')
          result.latestNonEmptyText = result.lastText || result.latestNonEmptyText
          result.stopReason = stopReason
          result.errorMessage = errorMessage
          pendingNote = result.lastText
        }
        if (event.type === 'tool_execution_start' || event.type === 'tool_execution_end') {
          publishNote()
          const step = recordSubagentTool(result.trace, event)
          if (step) publish(step)
        }
      }
      process.stdout.on('data', data => {
        buffer += data
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''
        for (const line of lines) processLine(line)
      })
      process.stderr.on('data', data => { result.stderr += data })
      process.on('close', code => {
        if (buffer.trim()) processLine(buffer)
        resolve(code ?? 0)
      })
      process.on('error', () => resolve(1))
      const abort = () => { cancelled = true; process.kill() }
      if (signal?.aborted) abort()
      else signal?.addEventListener('abort', abort, { once: true })
      process.once('close', () => signal?.removeEventListener('abort', abort))
    })
    result.status = cancelled || result.stopReason === 'aborted' ? 'cancelled'
      : result.exitCode !== 0 || result.stopReason === 'error' ? 'failed' : 'completed'
    result.trace.steps = result.trace.steps.map(step => step.role === 'tool' && step.status === 'running'
      ? { ...step, status: 'error', error: '执行中断，未收到工具回执' } : step)
    return result
  } finally {
    await fs.promises.rm(prompt.directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
}

export default function registerSubagent(pi: ExtensionAPI) {
  const agents = discoverAgents()
  if (agents.length === 0) return
  pi.registerTool({
    name: 'subagent',
    label: 'Subagent',
    description: '将范围明确的独立任务委派给可用的专业角色，按角色目录选择并交接必要材料。',
    parameters: Type.Object({
      agent: Type.String({ minLength: 1, description: `选择与任务目标及预期产出匹配的专业角色。${formatAgentList(agents)}。` }),
      task: Type.String({ minLength: 1, description: '描述子任务的目标、范围、预期产出、必要的项目虚拟路径及约束。子任务不继承主会话的对话历史、记忆、图片或已加载的 Skills。传入执行任务所需的内容摘录、故事时点、信息揭示边界、作者已确认的决定与必要的方法资料。需要写入资源时，明确已获授权的目标、修改范围及预期产物。' }),
    }, { additionalProperties: false }),
    async execute(_id, params, signal, onUpdate, context) {
      const agent = agents.find(item => item.name === params.agent)
      if (!agent) throw new Error(`[UNKNOWN_AGENT] 未知子任务角色：${params.agent}。可用角色：${formatAgentList(agents)}`)
      const result = await runAgent(agent, params.task, context.cwd,
        context.model ? `${context.model.provider}/${context.model.id}` : undefined,
        context.thinkingLevel === 'off' ? undefined : context.thinkingLevel,
        signal, onUpdate)
      const fallback = result.status === 'cancelled' ? 'Subagent was aborted'
        : result.status === 'failed' ? 'Subagent failed without output' : '(no output)'
      const report = result.status === 'completed' ? result.lastText : result.latestNonEmptyText
      // Cancellation owns the outcome; incidental runtime warnings remain in details.stderr.
      const diagnostic = result.errorMessage || (result.status === 'cancelled' ? fallback : result.stderr || fallback)
      const output = result.status === 'completed' ? report : [
        result.status === 'cancelled' ? '[CANCELLED] ' + diagnostic : diagnostic,
        report,
      ].filter(Boolean).join('\n\n阶段报告：\n')
      return { content: [{ type: 'text', text: output }], isError: result.status !== 'completed',
        details: { agent: agent.name, report, subagent: result.trace } }
    },
  })
}
