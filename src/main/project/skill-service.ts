import { createHash } from 'node:crypto'
import type { ManagedSkillDetail, SkillDocument, SkillManagerDraft } from '../../shared/app-contracts'
import { changeResources, getProjectVfs, skillDefinition, updateBundledSkills } from './project-vfs'
import { childPath, segments, VfsError, type ResourceTransaction, type Snapshot } from './vfs'
import { checkDigest } from './resource-validation'
import { documentChange, type ResourceMutation } from './resource-mutation'

type View = Pick<ResourceTransaction, 'snapshot' | 'exist' | 'walk'>

function skillAddress(address: string, definition = false): string[] {
  const parts = segments(address)
  if (parts[0] !== 'skill' || parts.length < (definition ? 3 : 2)) throw new VfsError('INVALID_PATH', '需要 Skill 资源地址')
  return parts
}

export async function listVfsSkills(root: string) {
  return (await getProjectVfs(root)).query('/skill', async tx => {
    const skills: ManagedSkillDetail[] = []
    const diagnostics: { path: string; message: string }[] = []
    for (const child of (await tx.snapshot('/skill')).children) {
      if (child.kind !== 'directory') continue
      const base = '/skill/' + child.name
      const path = base + '/SKILL.md'
      const references: ManagedSkillDetail['references'] = []
      let definition: ReturnType<typeof skillDefinition> | undefined
      let error: string | undefined
      try {
        async function visit(directory: string) {
          for (const child of (await tx.peek(directory))?.children ?? []) {
            const address = childPath(directory, child.name)
            references.push({ path: address, kind: child.kind })
            if (child.kind === 'directory') await visit(address)
          }
        }
        await visit(base)
        const entry = await tx.peek(path)
        if (entry?.kind === 'file' && entry.raw) {
          try { definition = skillDefinition(path, entry.raw) }
          catch (reason) { error = reason instanceof VfsError ? reason.message : 'Skill 定义无效' }
        }
      } catch (reason) { error = reason instanceof VfsError ? reason.message : '无法读取 Skill' }
      if (error) diagnostics.push({ path, message: error })
      skills.push({
        name: child.name, path, description: definition?.description ?? '', enabled: !!definition && !definition.disabled,
        valid: !!definition, error, references,
      })
    }
    return { skills, diagnostics }
  })
}

function projectDocument(entry: Snapshot): SkillDocument {
  if (entry.kind !== 'file') throw new VfsError('INVALID_PATH', '需要 Skill 文件地址', entry.path)
  return {
    path: entry.path, content: entry.content,
    digest: createHash('sha256').update(entry.raw).digest('hex'),
    description: typeof entry.attributes.description === 'string' ? entry.attributes.description : undefined,
    error: entry.diagnostics[0]?.message,
  }
}

export async function readVfsSkill(root: string, address: string) {
  skillAddress(address, true)
  return (await getProjectVfs(root)).query(address, async tx => projectDocument(await tx.snapshot(address)))
}

async function structureDigest(tx: View, address: string) {
  const hash = createHash('sha256')
  for await (const entry of tx.walk(address)) hash.update(JSON.stringify([entry.path, entry.kind, entry.raw]))
  return hash.digest('hex')
}

export async function skillVersion(root: string, address: string) {
  skillAddress(address)
  return (await getProjectVfs(root)).query(address, tx => structureDigest(tx, address))
}

export async function saveVfsSkill(root: string, draft: SkillManagerDraft, mode: 'create' | 'update') {
  if (!draft || (mode !== 'create' && mode !== 'update')) throw new VfsError('INVALID_FORMAT', 'Skill 保存参数无效')
  const parts = skillAddress(draft.path, true)
  if (typeof draft.content !== 'string' || (draft.description !== undefined && typeof draft.description !== 'string')) {
    throw new VfsError('INVALID_FORMAT', 'Skill 保存参数无效')
  }
  const isDefinition = parts.length === 3 && parts[2] === 'SKILL.md'
  const { value, changed } = await changeResources(root, [draft.path], async tx => {
    if (mode === 'create') {
      let dir = '/skill'
      for (const name of parts.slice(1, -1)) {
        dir += '/' + name
        if (!await tx.exist(dir)) await tx.declare(dir, 'directory')
      }
      await tx.declare(draft.path, 'file')
    } else {
      const current = await tx.snapshot(draft.path)
      if (current.kind !== 'file') throw new VfsError('INVALID_PATH', '需要 Skill 文件地址', draft.path)
      checkDigest(current, draft.expectedDigest)
    }
    // Definition fields and body form one validated candidate.
    if (isDefinition && (mode === 'create' || draft.description !== undefined)) {
      await tx.document(draft.path, draft.content, {
        name: parts[1],
        description: draft.description ?? '',
      })
    } else if (mode !== 'create' || draft.content !== '') await tx.content(draft.path, draft.content)
    return projectDocument(await tx.snapshot(draft.path))
  })
  return { value, change: changed ? documentChange('skills', value.path, mode === 'create' ? 'structure' : 'content') : undefined }
}

export async function deleteVfsSkill(root: string, address: string, expectedDigest: string) {
  const parts = skillAddress(address)
  const { value, changed } = await changeResources(root, [address], async tx => {
    if (expectedDigest !== await structureDigest(tx, address)) throw new VfsError('CONFLICT', 'Skill 版本已变化')
    await tx.delete(address)
    return { skillName: parts[1] }
  })
  return { value, change: changed ? documentChange('skills', address, 'deleted') : undefined }
}

export async function setVfsSkillEnabled(root: string, name: string, enabled: boolean) {
  if (typeof name !== 'string' || name.includes('/') || typeof enabled !== 'boolean') throw new VfsError('INVALID_FORMAT', 'Skill 开关参数无效')
  const address = '/skill/' + name + '/SKILL.md'
  const { value, changed } = await changeResources(root, [address], async tx => {
    await tx.attribute(address, 'disable-model-invocation', !enabled)
    return { skillName: name, enabled }
  })
  return { value, change: changed ? documentChange('skills', address, 'metadata') : undefined }
}

export async function refreshBundledSkills(root: string): Promise<ResourceMutation<void>> {
  await updateBundledSkills(root)
  return { value: undefined, change: { scope: 'skills', resourceId: 'skills', path: '/skill', kind: 'structure' } }
}
