const assert = require('node:assert/strict')
const http = require('node:http')
require('./register-typescript.cjs')

async function main() {
  const { ModelRuntime } = await import('@earendil-works/pi-coding-agent')
  const { InMemoryCredentialStore } = await import('@earendil-works/pi-ai')
  const requests = []
  const server = http.createServer((request, response) => {
    let data = ''
    request.on('data', chunk => { data += chunk })
    request.on('end', () => {
      requests.push({ path: request.url, headers: request.headers, body: JSON.parse(data) })
      response.writeHead(400, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'fixture capture complete', type: 'invalid_request_error' } }))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
    const context = { systemPrompt: 'Stable context', messages: [{ role: 'user', content: 'hello', timestamp: 1 }] }
    for (const api of ['openai-responses', 'openai-completions', 'anthropic-messages']) {
      const model = { id: 'test', name: 'test', api, provider: api === 'anthropic-messages' ? 'anthropic' : 'openai', baseUrl, reasoning: false, input: ['text'], contextWindow: 128000, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
      const runtime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, refreshOnCreate: false })
      runtime.registerProvider('cache-fixture', { api, baseUrl, models: [model] })
      await runtime.setRuntimeApiKey('cache-fixture', 'fixture-key')
      const registered = runtime.getModel('cache-fixture', 'test')
      for (const effort of [undefined, 'low']) {
        await runtime.completeSimple(registered, context, { maxRetries: 0, sessionId: 'a'.repeat(64), reasoning: effort })
        const capture = requests.at(-1)
        if (api === 'openai-responses') assert.equal(capture.body.prompt_cache_key, 'a'.repeat(64))
        if (api === 'anthropic-messages') assert.equal(capture.body.system[0].cache_control.type, 'ephemeral')
      }
      await runtime.completeSimple(registered, context, { maxRetries: 0, sessionId: 'a'.repeat(64), cacheRetention: 'none' })
      const uncached = requests.at(-1)
      if (api === 'openai-responses') assert.equal(uncached.body.prompt_cache_key, undefined)
      if (api === 'anthropic-messages') assert.equal(uncached.body.system[0].cache_control, undefined)
    }
    assert.equal(requests.length, 9)
    console.log('Verified native ModelRuntime HTTP cache fields for simple/default Responses, Completions, and Anthropic requests; no cost reduction is inferred from fixtures.')
  } finally { await new Promise(resolve => server.close(resolve)) }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
