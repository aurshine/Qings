import fs from 'fs'
import path from 'path'
import { parse } from 'yaml'
import { Type, type Static } from 'typebox'
import { parseSchema } from '../../../shared/pi-schema'
import { RESOURCE_SCOPES, type ResourceAccess, type ResourceScope } from '../../../shared/ai-contracts'

export { RESOURCE_SCOPES }
export type { ResourceAccess, ResourceScope }

const runtimeConfigurationSchema = Type.Object({
  configuration: Type.Object({
    tools: Type.String({ minLength: 1 }),
  }, { additionalProperties: false }),
}, { additionalProperties: false })

type RuntimeConfiguration = Static<typeof runtimeConfigurationSchema>

let runtimeRoot: string | null = null
let configuration: RuntimeConfiguration | null = null

export function initializeRuntimeConfiguration(aiResourcesRoot: string): RuntimeConfiguration {
  const resolvedRoot = path.resolve(aiResourcesRoot)
  const filePath = path.join(resolvedRoot, 'runtime.yaml')
  const parsed = parseSchema(runtimeConfigurationSchema, parse(fs.readFileSync(filePath, 'utf8')))
  runtimeRoot = resolvedRoot
  configuration = parsed
  return parsed
}

export function getRuntimeConfiguration(): RuntimeConfiguration {
  if (!configuration) {
    const developmentRoot = path.resolve(process.cwd(), 'resources', 'ai')
    if (fs.existsSync(path.join(developmentRoot, 'runtime.yaml'))) {
      return initializeRuntimeConfiguration(developmentRoot)
    }
    throw new Error('Qings runtime configuration has not been initialized')
  }
  return configuration
}

export function getAiResourcesRoot(): string {
  if (!runtimeRoot) getRuntimeConfiguration()
  return runtimeRoot!
}

export function canAccessResource(
  access: Partial<Record<ResourceScope, ResourceAccess>> | undefined,
  scope: ResourceScope,
  operation: 'read' | 'write',
): boolean {
  const granted = access?.[scope] ?? 'none'
  return granted === 'write' || (granted === 'read' && operation === 'read')
}
