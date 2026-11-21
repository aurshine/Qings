import { Type, type Static } from 'typebox'
import { parseSchema, StringEnum } from '../../../shared/pi-schema'
import type { ResourceAccess } from '../../../shared/ai-contracts'
import type { AiToolExecutionContext } from '../tools/common/tool-context'

const accessLevel = StringEnum(['none', 'read', 'write'] as const)
const agentAccessSchema = Type.Object({
  workspace: accessLevel,
  plot: accessLevel,
  skills: accessLevel,
  memory: accessLevel,
}, { additionalProperties: false })

export type AgentAccess = Static<typeof agentAccessSchema>

export function parseAgentAccess(value: unknown): AgentAccess {
  return parseSchema(agentAccessSchema, value)
}

function intersectAccess(role: ResourceAccess, parent: ResourceAccess = 'none'): ResourceAccess {
  if (role === 'none' || parent === 'none') return 'none'
  return role === 'write' && parent === 'write' ? 'write' : 'read'
}

/** Role files declare maximum access; a child can never enlarge the parent grant. */
export function bindAgentAccess(access: AgentAccess, parent: AiToolExecutionContext): Pick<AiToolExecutionContext, 'resourceAccess' | 'memoryAccess'> {
  return {
    resourceAccess: {
      workspace: intersectAccess(access.workspace, parent.resourceAccess?.workspace),
      plot: intersectAccess(access.plot, parent.resourceAccess?.plot),
      skills: intersectAccess(access.skills, parent.resourceAccess?.skills),
    },
    memoryAccess: intersectAccess(access.memory, parent.memoryAccess),
  }
}
