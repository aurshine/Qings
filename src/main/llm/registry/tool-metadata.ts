import fs from 'fs'
import path from 'path'
import { parse } from 'yaml'
import { Type, type Static } from 'typebox'
import { parseSchema, StringEnum } from '../../../shared/pi-schema'
import { getRuntimeConfiguration, RESOURCE_SCOPES } from '../runtime/runtime-config'

const toolConfigurationSchema = Type.Object({
  tools: Type.Array(Type.Object({
    id: Type.String({ minLength: 1, maxLength: 80 }),
    enabled: Type.Boolean(),
    name: Type.String({ minLength: 1 }),
    description: Type.String({ minLength: 1 }),
    visibility: StringEnum(['public', 'internal'] as const),
    category: StringEnum(['read', 'write', 'project'] as const),
    scopes: Type.Array(StringEnum(RESOURCE_SCOPES)),
  }, { additionalProperties: false }), { minItems: 1 }),
}, { additionalProperties: false })

type ToolConfiguration = Static<typeof toolConfigurationSchema>

let toolConfiguration: ToolConfiguration | null = null
let toolMetadata = new Map<string, AiToolMetadata>()

export function initializeToolRegistryConfiguration(aiResourcesRoot: string): void {
  const runtime = getRuntimeConfiguration()
  const filePath = path.join(aiResourcesRoot, runtime.configuration.tools)
  const parsed = parseSchema(toolConfigurationSchema, parse(fs.readFileSync(filePath, 'utf8')))
  const ids = new Set<string>()
  for (const tool of parsed.tools) {
    if (ids.has(tool.id)) throw new Error(`Tool 配置存在重复 id：${tool.id}`)
    ids.add(tool.id)
  }
  toolConfiguration = parsed
  toolMetadata = new Map(parsed.tools.filter(tool => tool.enabled).map(tool => [tool.id, {
    id: tool.id,
    name: tool.name,
    description: tool.description,
    visibility: tool.visibility,
    category: tool.category,
    scopes: [...tool.scopes],
  }]))
}

export function getToolConfiguration(): ToolConfiguration {
  if (!toolConfiguration) initializeToolRegistryConfiguration(path.resolve(process.cwd(), 'resources', 'ai'))
  return toolConfiguration!
}

export function getToolMetadata(toolId: string): AiToolMetadata | null {
  getToolConfiguration()
  return toolMetadata.get(toolId) ?? null
}

export function getToolCatalog(): AiToolMetadata[] {
  getToolConfiguration()
  return [...toolMetadata.values()].map(tool => ({
    ...tool,
    scopes: [...(tool.scopes ?? [])],
  }))
}

interface AiToolMetadata {
  id: string; name: string; description: string
  visibility: 'public' | 'internal'
  category: 'read' | 'write' | 'project'
  scopes?: import('../runtime/runtime-config').ResourceScope[]
}
