import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import type { Message } from '@earendil-works/pi-ai'
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { withFileMutationQueue } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'
import { spawnPi } from '../subagent-runtime'
import { discoverAgents, formatAgentList, type AgentConfig } from './agents'

interface UsageStats {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  cost: number
  contextTokens: number
  turns: number
}

interface SubagentResult {
  agent: string
  task: string
  status: 'completed' | 'failed' | 'cancelled'
  exitCode: number
  messages: Message[]
  stderr: string
  usage: UsageStats
  model?: string
  stopReason?: string
  errorMessage?: string
}

interface SubagentDetails {
  agent: string
  status: SubagentResult['status']
  result: SubagentResult
}

function finalOutput(messages: Message[], allowStageFallback = false): string {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]
    if (message.role !== 'assistant') continue
    const report = message.content.filter(part => part.type === 'text').map(part => part.text).join('\n')
    if (report || !allowStageFallback) return report
  }
  return ''
}

async function writePrompt(agent: AgentConfig): Promise<{ directory: string; filePath: string }> {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'qings-subagent-prompt-'))
  const filePath = path.join(directory, 'system.md')
  await withFileMutationQueue(filePath, () => fs.promises.writeFile(filePath, agent.systemPrompt, { encoding: 'utf8', mode: 0o600 }))
  return { directory, filePath }
}

async function runAgent(agent: AgentConfig, task: string, cwd: string, model: string | undefined, thinking: string | undefined,
  signal: AbortSignal | undefined, onUpdate: ((result: AgentToolResult<SubagentDetails>) => void) | undefined): Promise<SubagentResult> {
  const prompt = await writePrompt(agent)
  const result: SubagentResult = {
    agent: agent.name,
    task,
    status: 'completed',
    exitCode: 0,
    messages: [],
    stderr: '',
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 },
    model,
  }
  const args = ['--mode', 'json', '-p', '--no-session', '--system-prompt', prompt.filePath, '--tools', agent.tools.join(',')]
  if (model) args.push('--model', model)
  if (thinking) args.push('--thinking', thinking)
  args.push(`任务：${task}`)
  let cancelled = false
  try {
    const process = await spawnPi(args, cwd, agent.access)
    result.exitCode = await new Promise<number>(resolve => {
      // Node's stream decoder carries incomplete UTF-8 characters between chunks.
      process.stdout.setEncoding('utf8')
      process.stderr.setEncoding('utf8')
      let buffer = ''
      const publish = () => onUpdate?.({
        content: [{ type: 'text', text: finalOutput(result.messages) || '(running...)' }],
        details: { agent: agent.name, status: result.status, result },
      })
      const processLine = (line: string) => {
        if (!line.trim()) return
        let event: { type?: string; message?: Message }
        try { event = JSON.parse(line) as typeof event } catch { return }
        if (event.type === 'message_end' && event.message) {
          result.messages.push(event.message)
          if (event.message.role === 'assistant') {
            result.usage.turns++
            const usage = event.message.usage
            result.usage.input += usage.input || 0
            result.usage.output += usage.output || 0
            result.usage.cacheRead += usage.cacheRead || 0
            result.usage.cacheWrite += usage.cacheWrite || 0
            result.usage.cost += usage.cost?.total || 0
            result.usage.contextTokens = usage.totalTokens || 0
            result.model ||= event.message.model
            result.stopReason = event.message.stopReason
            result.errorMessage = event.message.errorMessage
          }
          publish()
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
      agent: Type.String({ minLength: 1, description: `专业角色名称。可用角色：${formatAgentList(agents)}。` }),
      task: Type.String({ minLength: 1, description: '目标、范围、预期产出与必要的项目虚拟路径。子任务不继承当前历史、记忆、图片或已加载的 Skills；传入所需摘录、叙事截止、作者决定和方法资料。需要保存资源时给出获授权的目标与范围。' }),
    }, { additionalProperties: false }),
    async execute(_id, params, signal, onUpdate, context) {
      const agent = agents.find(item => item.name === params.agent)
      if (!agent) throw new Error(`未知子任务角色：${params.agent}。可用角色：${formatAgentList(agents)}`)
      const result = await runAgent(agent, params.task, context.cwd,
        context.model ? `${context.model.provider}/${context.model.id}` : undefined,
        context.thinkingLevel === 'off' ? undefined : context.thinkingLevel,
        signal, onUpdate)
      const fallback = result.status === 'cancelled' ? 'Subagent was aborted'
        : result.status === 'failed' ? 'Subagent failed without output' : '(no output)'
      const report = finalOutput(result.messages, result.status !== 'completed')
      // Cancellation owns the outcome; incidental runtime warnings remain in details.stderr.
      const diagnostic = result.errorMessage || (result.status === 'cancelled' ? fallback : result.stderr || fallback)
      const output = result.status === 'completed' ? report : [diagnostic, report].filter(Boolean).join('\n\n阶段报告：\n')
      const details: SubagentDetails = { agent: agent.name, status: result.status, result }
      if (result.status !== 'completed') throw Object.assign(new Error(output), { details })
      return { content: [], details: { agent: agent.name, report: output } }
    },
  })
}
