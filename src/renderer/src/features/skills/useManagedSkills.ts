import { useCallback, useEffect, useRef, useState } from 'react'
import { ProjectRequestGuard, type ProjectResourceSnapshot } from '../../../../shared/project-ref'
import type { SkillManagerPayload } from '../../global'
import { showError } from '../../utils/toastManager'

/** Owns Skill loading, selection and project-scoped invalidation, not page navigation. */
export function useManagedSkills(rootPath: string | null, visible: boolean) {
  const activeRoot = useRef(rootPath)
  const requests = useRef(new ProjectRequestGuard(rootPath))
  if (activeRoot.current !== rootPath) { activeRoot.current = rootPath; requests.current.switchProject(rootPath) }
  const [payload, setPayload] = useState<ProjectResourceSnapshot<SkillManagerPayload> | null>(null)
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [loading, setLoading] = useState(false)
  const reload = useCallback(async () => {
    if (!rootPath || activeRoot.current !== rootPath) return
    const accepts = requests.current.begin()
    setLoading(true)
    try {
      const result = await window.electronAPI.listManagedSkills(rootPath)
      if (!accepts(result) || result.resourceId !== 'skills') return
      setPayload(result)
      if (result.diagnostics?.length) showError('部分 Skill 无法加载', result.diagnostics.map(item => item.message).join('\n'))
      setSelectedName(current => current && result.skills.some(skill => skill.name === current) ? current : result.skills[0]?.name ?? null)
      return result
    } catch (error) {
      if (accepts({ projectRef: rootPath })) showError('加载 Skill 配置失败', error)
      return undefined
    } finally { if (accepts({ projectRef: rootPath })) setLoading(false) }
  }, [rootPath])
  useEffect(() => { setPayload(null); setSelectedName(null); setCreating(false); setLoading(false) }, [rootPath])
  useEffect(() => { if (visible) void reload() }, [visible, reload])
  useEffect(() => window.electronAPI.onAiResourceChanged(event => {
    if (visible && event.projectRef === rootPath && event.scope === 'skills') void reload()
  }), [rootPath, visible, reload])
  const currentPayload = payload?.projectRef === rootPath ? payload : null
  return { payload: currentPayload, selectedName, setSelectedName, selectedSkill: currentPayload?.skills.find(skill => skill.name === selectedName) ?? null, creating, setCreating, loading, reload }
}
