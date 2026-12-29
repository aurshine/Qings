const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

// A synthetic HTTP model verifies evaluation plumbing, never memory quality.
async function main() {
  const repo = path.resolve(__dirname, '..')
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-memory-evaluation-check-'))
  const requests = []
  const topic = '/memory/分话节奏.md'
  const original = '- 【偏好 · 分话节奏 · 所有话末】结尾都用危机中断。'
  const corrected = '追击篇在危机处中断，日常篇用下次相约的小事收尾。'
  let observerCalls = 0
  const server = http.createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    const payload = JSON.parse(body)
    requests.push(payload)
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const chunk = (delta, finish_reason) => ({
      id: 'offline-evaluation', object: 'chat.completion.chunk', created: 1,
      model: 'offline-evaluation', choices: [{ index: 0, delta, finish_reason }],
    })
    const readFixture = requests.length === 1 || requests.length === 4
    let content = 'Offline evaluation transport check.'
    if (JSON.stringify(payload.messages).includes('<memory-plan>')) {
      const plan = ++observerCalls === 1 ? { read: [topic], edits: [] } : { read: [], edits: [{
        path: topic, dimension: '分话节奏', kind: '偏好', scope: '日常篇与追击篇', before: original,
        after: corrected, evidence: '其实只限追击篇',
      }] }
      content = '<observations>作者说明了适用范围</observations>\n<memory-plan>' + JSON.stringify(plan) + '</memory-plan>'
    }
    const delta = readFixture ? { role: 'assistant', tool_calls: [{
      index: 0, id: 'fixture-read', type: 'function',
      function: { name: 'read', arguments: JSON.stringify({ requests: [{ path: '/fiction/present.md' }] }) },
    }] } : { role: 'assistant', content }
    response.write('data: ' + JSON.stringify(chunk(delta, null)) + '\n\n')
    response.write('data: ' + JSON.stringify(chunk({}, readFixture ? 'tool_calls' : 'stop')) + '\n\n')
    response.end('data: [DONE]\n\n')
  })
  try {
    const baseline = path.join(sandbox, 'baseline')
    fs.mkdirSync(path.join(baseline, 'prompts'), { recursive: true })
    fs.writeFileSync(path.join(baseline, 'prompts/main-agent.md'), fs.readFileSync(path.join(repo, 'prompts/main-agent.md'), 'utf8') + '\nBASELINE_PROMPT_MARKER\n')
    fs.cpSync(path.join(repo, 'resources/ai'), path.join(baseline, 'ai'), { recursive: true })
    const skill = path.join(baseline, 'ai/skills/custom-skill-creator/SKILL.md')
    fs.writeFileSync(skill, fs.readFileSync(skill, 'utf8').replace(/^description: .+$/m, 'description: "BASELINE_CATALOG_MARKER"'))
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const result = await promisify(execFile)(process.execPath, [
      'scripts/evaluate-agent.cjs', 'readonly-analysis', '--baseline-dir', baseline,
    ], {
      cwd: repo, timeout: 60000,
      env: { ...process.env, QINGS_MEMORY_EVAL_URL: `http://127.0.0.1:${server.address().port}/v1`, QINGS_MEMORY_EVAL_MODEL: 'offline-evaluation' },
    })
    assert.equal(requests.length, 6, 'Each variant must read the sample manuscript and run a fresh recall session')
    for (const [index, request] of requests.entries()) {
      const system = JSON.stringify(request.messages.filter(message => message.role === 'system' || message.role === 'developer'))
      assert.equal(system.includes('BASELINE_PROMPT_MARKER'), index < 3, 'Wrong system prompt variant')
      assert.equal(system.includes('BASELINE_CATALOG_MARKER'), index < 3, 'Wrong Skill resource variant')
      assert.ok(request.tools.some(tool => tool.function.name === 'read'))
    }
    for (const index of [1, 4]) {
      const reply = requests[index].messages.find(message => message.role === 'tool' && message.tool_call_id === 'fixture-read')
      assert.match(JSON.stringify(reply?.content ?? ''), /唯主动把接班时间写清/, 'Sample manuscript must be readable through VFS')
    }
    const directory = /Evidence: (.+)\. This runner/.exec(result.stdout)?.[1]
    assert.ok(directory, result.stdout)
    for (const variant of ['before', 'after']) {
      const evidence = JSON.parse(fs.readFileSync(path.join(directory, `readonly-analysis-${variant}.json`), 'utf8'))
      assert.equal(evidence.error, undefined)
      assert.equal(evidence.memoryAction, 'none')
      assert.equal(evidence.backgroundMemory, variant === 'after')
      assert.ok(evidence.turns.every(turn => !turn.memoryUsage.length), 'Read-only turns must not trigger observation')
      assert.deepEqual(evidence.saved, evidence.final, 'Read-only recall must preserve memory')
      assert.equal(evidence.turns[1].sessionId, 'fresh-recall')
      assert.ok(evidence.aiDirectory.startsWith(directory + path.sep), 'Evidence must retain its own AI resources')
      const capturedSkill = fs.readFileSync(path.join(evidence.aiDirectory, 'skills/custom-skill-creator/SKILL.md'), 'utf8')
      assert.equal(capturedSkill.includes('BASELINE_CATALOG_MARKER'), variant === 'before')
    }

    const routingResult = await promisify(execFile)(process.execPath, [
      'scripts/evaluate-agent.cjs', '--suite', 'skill-routing', 'selected-dialogue-copyedit',
    ], {
      cwd: repo, timeout: 60000,
      env: { ...process.env, QINGS_MEMORY_EVAL_URL: `http://127.0.0.1:${server.address().port}/v1`, QINGS_MEMORY_EVAL_MODEL: 'offline-evaluation' },
    })
    assert.equal(requests.length, 7, 'The Skill routing case must run only its requested turn')
    const userInput = requests[6].messages.find(message => message.role === 'user')
    assert.match(JSON.stringify(userInput?.content ?? ''), /<SelectedText.*?present\.md/)
    const routingDirectory = /Evidence: (.+)\. This runner/.exec(routingResult.stdout)?.[1]
    assert.ok(routingDirectory, routingResult.stdout)
    assert.equal(path.basename(path.dirname(routingDirectory)), 'skill-routing')
    const routingEvidence = JSON.parse(fs.readFileSync(path.join(routingDirectory, 'selected-dialogue-copyedit-after.json'), 'utf8'))
    assert.equal(routingEvidence.error, undefined)
    assert.equal(routingEvidence.turns.length, 1)
    assert.equal(routingEvidence.turns[0].runStatus, 'completed')
    assert.deepEqual(routingEvidence.initial, {})
    assert.deepEqual(routingEvidence.final, { '/memory/memory.md': '' }, 'The host only initializes the empty brief on a new project')
    const learning = await promisify(execFile)(process.execPath, [
      'scripts/evaluate-agent.cjs', 'light-novel-hook-correction', '--baseline-dir', baseline,
    ], {
      cwd: repo, timeout: 60000,
      env: { ...process.env, QINGS_MEMORY_EVAL_URL: 'http://127.0.0.1:' + server.address().port + '/v1', QINGS_MEMORY_EVAL_MODEL: 'offline-evaluation' },
    })
    const learningDir = /Evidence: (.+)\. This runner/.exec(learning.stdout)?.[1]
    assert.ok(learningDir, learning.stdout)
    assert.equal(observerCalls, 2, 'Only the current learn turn should read and revise its topic')
    const reports = ['before', 'after'].map(name => JSON.parse(fs.readFileSync(path.join(learningDir, 'light-novel-hook-correction-' + name + '.json'), 'utf8')))
    const [prior, current] = reports
    assert.equal(prior.backgroundMemory, false)
    assert.deepEqual(prior.initial, prior.final)
    assert.equal(current.turns[0].memoryUsage.length, 2)
    assert.equal(current.turns[1].memoryUsage.length, 0)
    assert.equal(current.saved[topic], current.initial[topic].replace(original, '- 【偏好 · 分话节奏 · 日常篇与追击篇】' + corrected))
    assert.deepEqual(current.turns[0].memory, current.saved)
    assert.deepEqual(current.saved, current.final)
    assert.ok(fs.existsSync(path.join(current.aiDirectory, '../prompts/memory-agent.md')))
    assert.equal(requests.length, 13)
    assert.ok(!JSON.stringify(requests[10].messages).includes(original), 'Observation starts with the brief and topic list')
    assert.ok(JSON.stringify(requests[11].messages).includes(original), 'A topic request must retrieve its contents')
    console.log('Verified loopback transport, legacy and current snapshots, read-only turns, background topic updates before recall and Skill routing. Synthetic responses do not evaluate model behavior.')
  } finally {
    await new Promise(resolve => server.close(resolve))
    assert.equal(path.dirname(sandbox), path.resolve(os.tmpdir()), 'Cleanup must stay in the temporary directory')
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
