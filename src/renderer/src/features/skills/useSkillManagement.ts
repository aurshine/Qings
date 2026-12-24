import { useEffect, useState, type ComponentProps } from 'react'
import type { SkillExplorer } from './SkillExplorer'
import type { SkillTarget, SkillWorkspace } from './SkillWorkspace'
import { useManagedSkills } from './useManagedSkills'

export function useSkillManagement(rootPath: string | null, visible: boolean, isCurrent: () => boolean): {
  explorer: ComponentProps<typeof SkillExplorer>
  workspace: ComponentProps<typeof SkillWorkspace>
  open: (path: string, command?: SkillTarget['command']) => Promise<boolean>
  workspaceKey: string
} {
  const { payload, selectedName, setSelectedName, selectedSkill, creating, setCreating, loading, reload: load } = useManagedSkills(rootPath, visible)
  const [target, setTarget] = useState<SkillTarget>()
  useEffect(() => { setTarget(undefined) }, [rootPath, visible])
  const reload = async () => { await load() }
  return {
    async open(path, command) {
      const result = await load()
      if (!result || !isCurrent()) return false
      const skill = result.skills.find(item => item.path === path ||
        item.references.some(ref => ref.kind === 'file' && ref.path === path))
      if (!skill) return false
      setCreating(false)
      setSelectedName(skill.name)
      setTarget({ path, command })
      return true
    },
    workspaceKey: JSON.stringify([rootPath, selectedSkill?.name, creating]),
    explorer: {
      rootPath, payload, loading, selectedName: creating ? null : selectedName,
      onSelect: skill => { setTarget(undefined); setSelectedName(skill.name); setCreating(false) },
      onCreate: () => { setTarget(undefined); setCreating(true); setSelectedName(null) },
      onRefresh: reload,
    },
    workspace: {
      rootPath, payload, skill: selectedSkill, creating, target,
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
