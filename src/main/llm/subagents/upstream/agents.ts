import fs from 'node:fs'
import path from 'node:path'
import { parseFrontmatter } from '@earendil-works/pi-coding-agent'
import { bundledAgentsDirectory } from '../subagent-runtime'
import { parseAgentAccess, type AgentAccess } from '../agent-access'
import { getToolCatalog } from '../../registry/tool-metadata'

export interface AgentConfig {
  name: string
  description: string
  tools: string[]
  access: AgentAccess
  systemPrompt: string
}

type AgentFrontmatter = {
  name?: unknown
  description?: unknown
  tools?: unknown
  access?: unknown
}

function parseToolList(value: unknown): string[] {
  if (!Array.isArray(value) && typeof value !== 'string') throw new Error('子任务角色必须声明 tools，可用空数组表示无工具')
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  if (values.some(item => typeof item !== 'string' || !item.trim())) throw new Error('子任务工具名单必须为非空工具名')
  return (values as string[])
    .map(item => item.trim())
    .filter(Boolean)
}

/** Load only Qings's packaged roles. Project and user agent files are not an authorization source. */
export function discoverAgents(): AgentConfig[] {
  const directory = bundledAgentsDirectory()
  if (!fs.existsSync(directory)) return []
  const knownTools = new Set(getToolCatalog().map(tool => tool.id))
  const entries = fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
    .sort((left, right) => left.name.localeCompare(right.name))
  const agents = entries.map(entry => {
    const filePath = path.join(directory, entry.name)
    const { frontmatter, body } = parseFrontmatter<AgentFrontmatter>(fs.readFileSync(filePath, 'utf8'))
    if (typeof frontmatter.name !== 'string' || !frontmatter.name.trim()
      || typeof frontmatter.description !== 'string' || !frontmatter.description.trim()
      || !body.trim()) {
      throw new Error(`子任务角色定义无效：${entry.name}`)
    }
    const tools = parseToolList(frontmatter.tools)
    if (new Set(tools).size !== tools.length) throw new Error(`子任务角色工具重复：${frontmatter.name}`)
    for (const tool of tools) if (!knownTools.has(tool)) throw new Error(`子任务角色声明了未知或停用工具：${frontmatter.name}/${tool}`)
    let access: AgentAccess
    try { access = parseAgentAccess(frontmatter.access) }
    catch { throw new Error(`子任务角色资源权限无效：${frontmatter.name}，access 必须明确 workspace/plot/skills/memory 的 none/read/write`) }
    return { name: frontmatter.name, description: frontmatter.description, tools, access, systemPrompt: body }
  })
  const names = new Set<string>()
  for (const agent of agents) {
    if (names.has(agent.name)) throw new Error(`子任务角色名称重复：${agent.name}`)
    names.add(agent.name)
  }
  return agents
}

export function formatAgentList(agents: AgentConfig[]): string {
  return agents.map(agent => `${agent.name}: ${agent.description}`).join('; ') || 'none'
}
