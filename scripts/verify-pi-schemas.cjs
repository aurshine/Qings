const { projectTools } = require('./resource-tool-fixture.cjs')
const { createProjectTools } = require('../src/main/llm/registry/tool-registry.ts')
const assert = require('node:assert/strict')
const path = require('node:path')
const http = require('node:http')
require('./register-typescript.cjs')
const { initializeRuntimeConfiguration } = require('../src/main/llm/runtime/runtime-config.ts')
const { initializeToolRegistryConfiguration } = require('../src/main/llm/registry/tool-registry.ts')

async function main() {
  const { validateToolArguments } = await import('@earendil-works/pi-ai')
  const root = path.resolve(__dirname, '../resources/ai')
  initializeRuntimeConfiguration(root)
  initializeToolRegistryConfiguration(root)

  const context = { memoryAccess: 'write', rootPath: root, resourceAccess: { workspace: 'write', plot: 'write', skills: 'write' }, sendResourceChanged: () => {} }
  const tools = createProjectTools(context, projectTools(context).map(tool => tool.name))
  const get = name => {
    const tool = tools.find(item => item.name === name)
    assert(tool, `missing Pi tool schema: ${name}`)
    return { name, description: tool.description, parameters: tool.parameters }
  }
  const call = (tool, args) => validateToolArguments(tool, { id: 'test', name: tool.name, arguments: args })
  const read = get('read'), edit = get('edit'), write = get('write'), move = get('move'), search = get('search')
  assert.deepEqual(read.parameters.required, ['requests'])
  assert.deepEqual(Object.keys(read.parameters.properties), ['requests'])
  assert.deepEqual(Object.keys(read.parameters.properties.requests.items.properties), ['path', 'offset', 'limit'])
  assert.equal(read.parameters.properties.requests.items.additionalProperties, false)
  assert.deepEqual(call(read, { requests: [{ path: '/fiction/a.md' }] }), { requests: [{ path: '/fiction/a.md' }] })
  assert.throws(() => call(read, { path: '/fiction/a.md' }), /Validation failed/)
  assert.throws(() => call(read, { requests: [] }), /Validation failed/)
  assert.throws(() => call(read, { requests: ['/fiction/a.md'] }), /Validation failed/)
  assert.throws(() => call(read, { requests: [{}] }), /Validation failed/)
  assert.throws(() => call(read, { requests: [{ path: '/fiction/a.md', offset: 0 }] }), /Validation failed/)
  assert.deepEqual(call(read, { requests: [{ path: '/fiction/a.md', limit: 20001 }] }), { requests: [{ path: '/fiction/a.md', limit: 20001 }] })
  assert.deepEqual(call(read, { requests: [{ path: '/fiction/a.md', limit: -7 }] }), { requests: [{ path: '/fiction/a.md', limit: -7 }] })
  assert.deepEqual(call(search, { path: '/fiction', query: 'x', limit: -1 }), { path: '/fiction', query: 'x', limit: -1 })
  assert.throws(() => call(read, { requests: [{ path: '/fiction/a.md', limit: 0 }] }), /Validation failed/)
  assert.throws(() => call(search, { path: '/fiction', query: 'x', limit: 0 }), /Validation failed/)
  assert.deepEqual(call(search, { path: '/fiction', query: 'x', limit: 101 }), { path: '/fiction', query: 'x', limit: 101 })
  assert.deepEqual(edit.parameters.required, ['path', 'old_text', 'new_text'])
  assert.deepEqual(write.parameters.required, ['path', 'mode', 'content'])
  assert.deepEqual(move.parameters.required, ['from', 'to'])
  assert(!tools.some(tool => tool.name === 'patch'))
  assert.deepEqual(call(edit, { path: '/memory/a.md', old_text: 'x', new_text: '' }), { path: '/memory/a.md', old_text: 'x', new_text: '' })
  for (const old_text of [undefined, '']) assert.throws(() => call(edit, { path: '/fiction/a.md', old_text, new_text: 'x' }), /Validation failed/)
  assert.throws(() => call(edit, { path: '/memory/a.md', old_text: 'x', new_text: 'y', expected_digest: 'a'.repeat(64) }), /Validation failed/)
  for (const mode of ['append', 'overwrite']) assert.deepEqual(call(write, { path: '/fiction/a.md', mode, content: '' }), { path: '/fiction/a.md', mode, content: '' })
  for (const mode of [undefined, 'create', 'insert']) assert.throws(() => call(write, { path: '/fiction/a.md', mode, content: 'x' }), /Validation failed/)
  assert.throws(() => call(write, { path: '/fiction/a.md', mode: 'append' }), /Validation failed/)
  const moving = { from: '/fiction/a.md', to: '/fiction/b.md' }
  assert.deepEqual(call(move, moving), moving)
  assert.throws(() => call(move, { ...moving, position: 2 }), /Validation failed/)
  assert.throws(() => call(write, { path: '/fiction/a.md', mode: 'overwrite', content: 'x'.repeat(1000001) }), /Validation failed/)
  assert(!tools.some(tool => ['create','delete'].includes(tool.name)))
  assert.throws(() => call(search, { path: '/fiction', query: 'x', area: 'all' }), /Validation failed/)
  for (const tool of tools) assert.equal(tool.parameters.additionalProperties, false)

  // Exercise Pi's actual wire conversion, including internal Skill tools, without a live provider.
  const { ModelRuntime } = await import('@earendil-works/pi-coding-agent')
  const { InMemoryCredentialStore } = await import('@earendil-works/pi-ai')
  const { opencodeProvider } = await import('@earendil-works/pi-ai/providers/opencode')
  const captures = []
  function findLookaround(value, at = '$') {
    if (!value || typeof value !== 'object') return
    if (typeof value.pattern === 'string' && /\(\?(?:[=!]|<[=!])/.test(value.pattern)) return `${at}.pattern`
    for (const [key, child] of Object.entries(value)) {
      const found = findLookaround(child, `${at}.${key}`)
      if (found) return found
    }
  }
  const server = http.createServer((request, response) => {
    let body = ''
    request.on('data', chunk => { body += chunk })
    request.on('end', () => {
      const payload = JSON.parse(body)
      captures.push(payload)
      const incompatible = findLookaround(payload.tools)
      if (incompatible) {
        response.writeHead(400, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ error: { message: `regex lookaround is not supported at ${incompatible}`, type: 'invalid_request_error', code: 'invalid_json_schema' } }))
        return
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`data: ${JSON.stringify({ type: 'response.completed', response: { id: 'schema-fixture', status: 'completed', output: [], usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } } })}\n\n`)
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
    const known = opencodeProvider().getModels().find(model => model.id === 'gpt-6-luna')
    assert(known, 'Pi catalog is missing the model from the reported request')
    const runtime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, refreshOnCreate: false })
    runtime.registerProvider('schema-fixture', { api: known.api, baseUrl, models: [{ ...known, baseUrl }] })
    await runtime.setRuntimeApiKey('schema-fixture', 'fixture-key')
    const model = runtime.getModel('schema-fixture', known.id)
    const transcript = { messages: [{ role: 'user', content: 'Check tool schemas.', timestamp: 1 }], tools }
    for (const effort of [undefined, 'low']) {
      const result = await runtime.completeSimple(model, transcript, { maxRetries: 0, reasoning: effort })
      assert.equal(result.stopReason, 'stop', result.errorMessage)
      const sent = captures.at(-1).tools
      assert.equal(sent.length, tools.length)
      for (const tool of tools) {
        assert.deepEqual(sent.find(item => item.name === tool.name).parameters, JSON.parse(JSON.stringify(tool.parameters)), `Pi changed the schema for ${tool.name}`)
      }
    }
    assert.equal(captures.length, 2)
  } finally { await new Promise(resolve => server.close(resolve)) }

  console.log('Verified Pi argument validation and actual Responses requests for every registered tool, including native Skill naming diagnostics.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
