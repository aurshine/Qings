import { handleTrustedIpc } from '../desktop/window'
import { requireOpenedProjectPath, projectSnapshot, projectRevision } from '../desktop/project-context'
import { listVfsSkills, readVfsSkill, saveVfsSkill, deleteVfsSkill, setVfsSkillEnabled, skillVersion, refreshBundledSkills } from '../project/skill-service'
import type { SkillManagerDraft } from '../../shared/app-contracts'
import { publishResourceMutation } from './publish-resource-mutation'

export function registerSkillHandlers() {
  handleTrustedIpc('skill:listManaged', async (_event, ref: string) => {
    const root = requireOpenedProjectPath(ref)
    const revision = projectRevision(ref)
    return projectSnapshot(ref, 'skills', await listVfsSkills(root), revision)
  })
  handleTrustedIpc('skill:readDocument', (_event, ref: string, path: string) => readVfsSkill(requireOpenedProjectPath(ref), path))
  handleTrustedIpc('skill:saveManaged', async (event, draft: SkillManagerDraft, mode, ref: string) =>
    publishResourceMutation(event, ref, await saveVfsSkill(requireOpenedProjectPath(ref), draft, mode)))
  handleTrustedIpc('skill:setEnabled', async (event, ref: string, name: string, enabled: boolean) =>
    publishResourceMutation(event, ref, await setVfsSkillEnabled(requireOpenedProjectPath(ref), name, enabled)))
  handleTrustedIpc('skill:deleteManaged', async (event, ref: string, path: string, expectedDigest: string) =>
    publishResourceMutation(event, ref, await deleteVfsSkill(requireOpenedProjectPath(ref), path, expectedDigest)))
  handleTrustedIpc('skill:structureVersion', (_event, ref: string, path: string) => skillVersion(requireOpenedProjectPath(ref), path))
  handleTrustedIpc('skill:updateBundled', async (event, ref: string) =>
    publishResourceMutation(event, ref, await refreshBundledSkills(requireOpenedProjectPath(ref))))
}
