import type { ComponentProps } from 'react'
import type { SkillExplorer } from './SkillExplorer'
import type { SkillWorkspace } from './SkillWorkspace'
import { useManagedSkills } from './useManagedSkills'

export function useSkillManagement(rootPath: string | null, visible: boolean, isCurrent: () => boolean): {
  explorer: ComponentProps<typeof SkillExplorer>
  workspace: ComponentProps<typeof SkillWorkspace>
  workspaceKey: string
} {
  const { payload, selectedName, setSelectedName, selectedSkill, creating, setCreating, loading, reload } = useManagedSkills(rootPath, visible)
  return {
    workspaceKey: JSON.stringify([rootPath, selectedSkill?.name, creating]),
    explorer: {
      rootPath, payload, loading, selectedName: creating ? null : selectedName,
      onSelect: skill => { setSelectedName(skill.name); setCreating(false) },
      onCreate: () => { setCreating(true); setSelectedName(null) },
      onRefresh: reload,
    },
    workspace: {
      rootPath, payload, skill: selectedSkill, creating,
      onCancelCreate: () => { setCreating(false); setSelectedName(payload?.skills[0]?.name ?? null) },
      onSaved: async name => {
        if (!isCurrent()) return
        setCreating(false)
        await reload()
        if (isCurrent()) setSelectedName(name)
      },
      onAutoSaved: reload,
      onDeleted: async () => {
        if (!isCurrent()) return
        setSelectedName(null)
        await reload()
      },
    },
  }
}
