const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
require('./register-typescript.cjs')
const { getProjectVfs } = require('../src/main/project/project-vfs.ts')
const { listVfsSkills, refreshBundledSkills, setVfsSkillEnabled } = require('../src/main/project/skill-service.ts')
const { ProjectSkillResources } = require('../src/main/llm/registry/skill-registry.ts')

async function main() {
  const temp = fs.realpathSync(os.tmpdir())
  const root = fs.mkdtempSync(path.join(temp, 'qings-skills-'))
  try {
    const pool = await getProjectVfs(root)
    const { skills, diagnostics } = await listVfsSkills(root)
    const installed = fs.readdirSync(path.resolve('resources/ai/skills'), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
    assert.deepEqual(skills.map(item => item.name).sort(), installed)
    assert.deepEqual(diagnostics, [])
    const resources = await ProjectSkillResources.load(root)
    const { formatSkillsForPrompt } = await import('@earendil-works/pi-coding-agent')
    const catalog = formatSkillsForPrompt(resources.getSessionSkills())
    const styleSkill = 'fiction-style-analysis'
    const styleCatalogEntry = /<name>fiction-style-analysis<\/name>/
    assert.equal(skills.find(skill => skill.name === styleSkill)?.enabled, false)
    assert.doesNotMatch(catalog, styleCatalogEntry)
    const task = '分析这一章的写作风格'
    const expanded = await resources.expandSkillCommand('/skill:' + styleSkill + ' ' + task)
    assert(expanded.includes('<skill name="' + styleSkill + '"'))
    assert(expanded.endsWith(task))
    for (const skill of skills) {
      assert.equal(catalog.includes('<name>' + skill.name + '</name>'), skill.enabled)
      const body = await resources.expandSkillCommand('/skill:' + skill.name)
      const referencePaths = new Set(skill.references.filter(item => item.kind === 'file' && item.path !== skill.path).map(item => item.path))
      for (const [, target] of body.matchAll(/\]\((references\/[^)]+)\)/g)) {
        const address = path.posix.resolve(path.posix.dirname(skill.path), target.split('#')[0])
        assert(referencePaths.has(address))
        assert.match((await pool.read(address)).text, /# /)
      }
      for (const { path: address, kind } of skill.references) {
        if (kind !== 'file') continue
        for (const [target] of (await pool.read(address, 1, -1)).text.matchAll(/\/skill\/[a-z0-9-]+\/(?:references\/)?[a-z0-9._-]+\.md/gi)) {
          assert(await pool.exist(target), address + ' contains an unavailable Skill link')
        }
      }
    }
    await setVfsSkillEnabled(root, styleSkill, true)
    const enabledResources = await ProjectSkillResources.load(root)
    assert.match(formatSkillsForPrompt(enabledResources.getSessionSkills()), styleCatalogEntry)
    await refreshBundledSkills(root)
    const refreshedResources = await ProjectSkillResources.load(root)
    assert.doesNotMatch(formatSkillsForPrompt(refreshedResources.getSessionSkills()), styleCatalogEntry)
    const cases = JSON.parse(fs.readFileSync('scripts/fixtures/memory/inputs.json', 'utf8'))
    const rubric = fs.readFileSync('scripts/fixtures/memory/rubric.md', 'utf8')
    assert.equal(new Set(cases.map(item => item.id)).size, cases.length)
    for (const item of cases) {
      assert(['none', 'save', 'update', 'forget'].includes(item.memoryAction))
      assert(rubric.includes('| ' + item.id + ' |'))
    }
    console.log('Verified packaged Skill definitions, project copies, working supporting links, Pi catalog and evaluation fixtures.')
  } finally {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(temp))
    fs.rmSync(root, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
