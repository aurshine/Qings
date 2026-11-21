const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const runtime = await loadPiFixture(`
    export { discoverAgents } from './src/main/llm/subagents/upstream/agents';
    export { createSubagentTool } from './src/main/llm/tools/subagent';
    export { bindAgentAccess } from './src/main/llm/subagents/agent-access';
    export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config';
    export { initializeToolRegistryConfiguration } from './src/main/llm/registry/tool-registry';
  `, 'subagent-config')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-role-config-'))
  const directory = path.join(root, 'subagents')
  const levels = ['none', 'read', 'write']
  const scopes = ['workspace', 'plot', 'skills', 'memory']
  const access = Object.fromEntries(scopes.map(scope => [scope, 'read']))
  const definition = (name, patch = {}) => {
    const metadata = { name, description: '由文件发现的独立任务', tools: ['read'], access, ...patch }
    return '---\n' + JSON.stringify(metadata) + '\n---\n执行文件定义的任务。'
  }
  const options = { root, context: { rootPath: root }, tools: [], onUsage() {} }
  try {
    fs.writeFileSync(path.join(root, 'runtime.yaml'), 'configuration:\n  tools: tools.yaml\n')
    fs.copyFileSync(path.resolve('resources/ai/tools.yaml'), path.join(root, 'tools.yaml'))
    fs.cpSync(path.resolve('resources/ai/tool-descriptions'), path.join(root, 'tool-descriptions'), { recursive: true })
    runtime.initializeRuntimeConfiguration(root)
    runtime.initializeToolRegistryConfiguration(root)
    assert.deepEqual(runtime.discoverAgents(), [], 'Missing directory should mean no configured roles')
    assert.equal(runtime.createSubagentTool(options), undefined, 'No roles must expose no delegation tool')
    fs.mkdirSync(directory)
    assert.equal(runtime.createSubagentTool(options), undefined)

    const file = path.join(directory, 'custom.md')
    fs.writeFileSync(file, definition('arbitrary-role'))
    let tool = runtime.createSubagentTool(options)
    assert.match(tool.parameters.properties.agent.description, /arbitrary-role: 由文件发现的独立任务/)
    fs.writeFileSync(file, definition('renamed-role', { description: '修改用途即更新目录', tools: [] }))
    tool = runtime.createSubagentTool(options)
    assert.match(tool.parameters.properties.agent.description, /renamed-role: 修改用途即更新目录/)
    assert.ok(!tool.parameters.properties.agent.description.includes('arbitrary-role'))
    assert.deepEqual(runtime.discoverAgents()[0].tools, [])
    await assert.rejects(tool.execute('old-name', { agent: 'arbitrary-role', task: 'x' }), /未知子任务角色/)

    fs.writeFileSync(path.join(directory, 'other.md'), definition('another-role', { tools: 'search, read' }))
    assert.deepEqual(runtime.discoverAgents().map(role => role.name).sort(), ['another-role', 'renamed-role'])
    fs.unlinkSync(file)
    assert.ok(!runtime.createSubagentTool(options).parameters.properties.agent.description.includes('renamed-role'))
    fs.unlinkSync(path.join(directory, 'other.md'))
    assert.equal(runtime.createSubagentTool(options), undefined, 'Deleting the last Markdown file removes the tool')

    for (const patch of [
      { access: undefined }, { access: { ...access, memory: 'admin' } },
      { access: { ...access, extra: 'read' } }, { access: { workspace: 'read' } },
      { tools: undefined }, { tools: ['read', 42] }, { tools: ['read', 'read'] }, { tools: ['bash'] },
      { description: '' },
    ]) {
      fs.writeFileSync(file, definition('invalid-role', patch))
      assert.throws(() => runtime.discoverAgents(), undefined, 'Invalid definitions must fail closed: ' + JSON.stringify(patch))
    }
    fs.writeFileSync(file, definition('duplicate'))
    fs.writeFileSync(path.join(directory, 'other.md'), definition('duplicate'))
    assert.throws(() => runtime.discoverAgents(), /名称重复/)

    for (const scope of scopes) for (const parent of levels) for (const role of levels) {
      const granted = runtime.bindAgentAccess({ ...access, [scope]: role }, {
        resourceAccess: { workspace: 'write', plot: 'write', skills: 'write', [scope]: parent },
        memoryAccess: scope === 'memory' ? parent : 'write',
      })
      const actual = scope === 'memory' ? granted.memoryAccess : granted.resourceAccess[scope]
      assert.equal(actual, levels[Math.min(levels.indexOf(parent), levels.indexOf(role))], `${scope}: role ${role}, parent ${parent}`)
    }
    assert.equal(runtime.bindAgentAccess(access, {}).memoryAccess, 'none', 'Missing parent grants must deny access')
    console.log('Verified Markdown-only add/rename/edit/delete, zero roles, tool validation and role/parent access intersection without production role names.')
  } finally {
    runtime.initializeRuntimeConfiguration(path.resolve('resources/ai'))
    runtime.initializeToolRegistryConfiguration(path.resolve('resources/ai'))
    fs.rmSync(root, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
