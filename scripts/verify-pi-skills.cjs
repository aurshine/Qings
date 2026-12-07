const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
require('./register-typescript.cjs')
const { getProjectVfs, releaseProjectVfs } = require('../src/main/project/project-vfs.ts')
const { ProjectSkillResources } = require('../src/main/llm/registry/skill-registry.ts')

async function main() {
  const temp = fs.realpathSync(os.tmpdir())
  const sandbox = fs.mkdtempSync(path.join(temp, 'qings-pi-skills-'))
  try {
    const roots = ['A', 'B'].map(name => {
      const root = path.join(sandbox, name)
      fs.mkdirSync(root)
      return root
    })
    const address = '/skill/workflow/SKILL.md'
    const pools = await Promise.all(roots.map(getProjectVfs))
    const template = (project, body, disabled) => '---\nname: workflow\ndescription: ' + project + '\ndisable-model-invocation: ' + disabled + '\nmetadata: [1, true]\n---\n' + body
    await Promise.all(pools.map((pool, i) => pool.transaction('/skill/workflow', async tx => {
      await tx.declare('/skill/workflow', 'directory')
      await tx.declare(address, 'file')
      await tx.edit(address, template('Project ' + (i + 1), 'body ' + (i + 1), i === 1))
    })))
    const { formatSkillsForPrompt } = await import('@earendil-works/pi-coding-agent')
    const [one, two] = await Promise.all(roots.map(root => ProjectSkillResources.load(root)))
    assert.match(formatSkillsForPrompt(one.getSessionSkills()), /Project 1/)
    assert.doesNotMatch(formatSkillsForPrompt(two.getSessionSkills()), /Project 1|Project 2/)
    assert.match(await two.expandSkillCommand('/skill:workflow'), /body 2/)
    await pools[1].transaction(address, tx => tx.edit(address, template('Project 2', 'latest work', true)))
    assert.match(await two.expandSkillCommand('/skill:workflow'), /latest work/)
    await pools[1].transaction(address, tx => tx.delete(address))
    assert.match(await two.expandSkillCommand('/skill:workflow'), /skill_unavailable/)
    assert.match(await one.expandSkillCommand('/skill:workflow'), /body 1/)
    assert.equal((await ProjectSkillResources.load(roots[0], false)).getSessionSkills().length, 0)
    await Promise.all(roots.map(releaseProjectVfs))
    console.log('Verified project-isolated Pi Skills, hidden catalog entries, explicit latest invocation and missing-definition handling.')
  } finally {
    assert.equal(path.dirname(path.resolve(sandbox)), path.resolve(temp))
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
