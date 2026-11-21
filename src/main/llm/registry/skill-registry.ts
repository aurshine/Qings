import type { Skill, ResourceDiagnostic } from '@earendil-works/pi-coding-agent'
import { getProjectVfs, skillDefinition } from '../../project/project-vfs'
import { listVfsSkills } from '../../project/skill-service'

export class ProjectSkillResources {
  private constructor(
    private readonly root: string | null,
    private readonly skills: Skill[],
    private readonly diagnostics: ResourceDiagnostic[],
  ) {}

  static async load(root: string | null, allowed = true): Promise<ProjectSkillResources> {
    if (!root || !allowed) return new ProjectSkillResources(null, [], [])
    const result = await listVfsSkills(root)
    const skills: Skill[] = result.skills.filter(skill => skill.valid).map(skill => ({
      name: skill.name, description: skill.description, filePath: skill.path,
      baseDir: '/skill/' + skill.name, disableModelInvocation: !skill.enabled,
      sourceInfo: { path: skill.path, source: 'project_custom', scope: 'project', origin: 'top-level' },
    }))
    return new ProjectSkillResources(root, skills, result.diagnostics.map(item => ({ type: 'warning', ...item })))
  }

  getSessionSkills(): Skill[] { return this.skills }
  getSkillDiagnostics(): ResourceDiagnostic[] { return this.diagnostics }

  async expandSkillCommand(text: string): Promise<string> {
    const command = /^\/skill:([^\s]*)(?:\s+([\s\S]*))?$/.exec(text)
    if (!command) return text
    const [, name, task = ''] = command
    const suffix = task ? '\n\n' + task : ''
    const skill = this.skills.find(item => item.name === name)
    if (this.root && skill) {
      try {
        const snapshot = await (await getProjectVfs(this.root)).query(skill.filePath, tx => tx.snapshot(skill.filePath))
        const { body } = skillDefinition(skill.filePath, snapshot.raw)
        return '<skill name="' + name + '" location="' + skill.filePath + '">\n参考路径相对于 ' + skill.baseDir + ' 解析。\n\n' + body + '\n</skill>' + suffix
      } catch { /* A changed or withdrawn definition is unavailable for this call. */ }
    }
    return '<skill_unavailable>\n指定的 Skill 当前不可用。说明此限制，继续可以独立完成的请求。\n</skill_unavailable>' + suffix
  }
}
