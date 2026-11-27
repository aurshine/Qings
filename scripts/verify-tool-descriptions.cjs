const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { parse } = require('yaml')
const { Value } = require('typebox/value')
require('./register-typescript.cjs')
const { initializeRuntimeConfiguration } = require('../src/main/llm/runtime/runtime-config.ts')
const { initializeToolRegistryConfiguration, createProjectTools, getToolMetadata } = require('../src/main/llm/registry/tool-registry.ts')

const root = path.resolve('resources/ai')
const temp = fs.realpathSync(os.tmpdir())
const fixture = fs.mkdtempSync(path.join(temp, 'qings-tool-config-'))
const catalog = fs.readFileSync(path.join(root, 'tools.yaml'), 'utf8')
const save = (name, text) => fs.writeFileSync(path.join(fixture, name), text)
try {
  save('runtime.yaml', 'configuration:\n  tools: catalog.yaml\n')
  save('catalog.yaml', catalog)
  assert.deepEqual(initializeRuntimeConfiguration(fixture), { configuration: { tools: 'catalog.yaml' } })
  initializeToolRegistryConfiguration(fixture)
  assert.equal(getToolMetadata('edit').category, 'write')
  save('runtime.yaml', 'configuration:\n  tools: ""\n')
  assert.throws(() => initializeRuntimeConfiguration(fixture))
  save('catalog.yaml', catalog.replace('category: write', 'category: invalid'))
  assert.throws(() => initializeToolRegistryConfiguration(fixture))
  save('catalog.yaml', catalog.replace('id: edit', 'id: read'))
  assert.throws(() => initializeToolRegistryConfiguration(fixture), /重复 id/)
} finally {
  initializeRuntimeConfiguration(root)
  initializeToolRegistryConfiguration(root)
  assert.equal(path.dirname(path.resolve(fixture)), path.resolve(temp))
  fs.rmSync(fixture, { recursive: true, force: true })
}
const tools = createProjectTools({ rootPath: temp, resourceAccess: { workspace: 'write', plot: 'write', skills: 'write' }, memoryAccess: 'write', sendResourceChanged() {} })
const configured = parse(catalog).tools.filter(item => item.enabled).map(item => item.id).sort()
assert.deepEqual(tools.map(tool => tool.name).sort(), configured)
assert.deepEqual(fs.readdirSync(path.join(root, 'tool-descriptions')).map(file => path.basename(file, '.md')).sort(), [...configured, 'subagent'].sort())
for (const tool of tools) {
  assert(tool.description.trim())
  assert.equal(tool.parameters.additionalProperties, false)
}
assert.deepEqual(Object.keys(tools.find(tool => tool.name === 'move').parameters.properties), ['from', 'to'])
assert.deepEqual(Object.keys(tools.find(tool => tool.name === 'read').parameters.properties), ['requests'])
const schemas = new Map(tools.map(tool => [tool.name, tool.parameters]))
const examples = require('./fixtures/tool-descriptions/inputs.json')
for (const { id, expectedCalls } of examples) {
  for (const call of expectedCalls) {
    if (call.name === 'subagent') continue // The separately registered tool is verified by verify:pi-schemas.
    const schema = schemas.get(call.name)
    assert(schema, `${id} references an unavailable resource tool: ${call.name}`)
    assert(Value.Check(schema, call.arguments), `${id} uses invalid ${call.name} arguments`)
  }
}
console.log('Verified VFS tool catalog routing, descriptions, entry schemas and example calls.')
