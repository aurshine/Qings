const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { parse, stringify } = require('yaml')

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-migrate-'))
const root = path.join(sandbox, '作品 A')
const yaml = path.join(root, '.llm.yaml')
const work = path.join(root, 'pi', 'memory-work.json')
const backups = () => fs.readdirSync(root).filter(name => name.startsWith('.qings-backup-'))
function run(args, status = 0) {
  const result = spawnSync(process.execPath, [path.join(__dirname, 'migrate-project.cjs'), root, ...args], { encoding: 'utf8' })
  const output = result.stdout + result.stderr
  assert(!/private-fixture|private-note/.test(output), 'Do not print credentials or memory text')
  assert.equal(result.status, status, output)
  return output
}

try {
  fs.mkdirSync(root)
  run(['--apply'])
  assert.deepEqual(fs.readdirSync(root), [])
  fs.mkdirSync(path.dirname(work))
  const old = {
    llm: [{ provider: 'fixture', API_KEY: 'private-fixture', url: 'https://example.test', models: ['writer'] }],
    chatgpt: { accounts: [{ id: 'a', label: 'A', clientId: 'client', tokens: { access: 'private-fixture', expires: 99, scopes: [] } }] },
    settings: {
      defaultThinkingLevel: 'low', modelThinkingLevels: { 'fixture/writer': 'high' }, backgroundMemory: true,
      memorySchedule: { frequency: 'custom', custom: { minutes: 5, turns: 7, characters: 1234 }, onSessionChange: false },
    },
  }
  const pending = [{ sessionId: 's', requestId: 'r', size: 321, fallback: { provider: 'fixture', model: 'writer' } }]
  const notes = [{ id: 'n', dimension: 'd', scope: 's', hypothesis: 'private-note', evidence: 'e', sessionId: 's', requestId: 'r', expires: 999, remaining: 2 }]
  const original = '# project\n' + stringify(old)
  const previous = JSON.stringify({ pending, notes, stats: { count: 3, lastLearned: 42 } })
  fs.writeFileSync(yaml, original)
  fs.writeFileSync(work, previous)
  run([])
  assert.equal(fs.readFileSync(yaml, 'utf8'), original)
  assert.equal(fs.readFileSync(work, 'utf8'), previous)
  assert.deepEqual(backups(), [])

  fs.writeFileSync(work, '{"pending":[{}],"notes":[]}')
  run(['--apply'], 1)
  assert.equal(fs.readFileSync(yaml, 'utf8'), original)
  assert.deepEqual(backups(), [])
  fs.writeFileSync(work, previous)
  run(['--apply'])
  const backup = path.join(root, backups()[0])
  assert.equal(fs.readFileSync(path.join(backup, '.llm.yaml'), 'utf8'), original)
  assert.equal(fs.readFileSync(path.join(backup, 'pi', 'memory-work.json'), 'utf8'), previous)
  const converted = fs.readFileSync(yaml, 'utf8')
  assert(converted.includes('# project'))
  const expected = structuredClone(old)
  delete expected.settings.defaultThinkingLevel
  expected.settings.memorySchedule = { frequency: 'standard' }
  assert.deepEqual(parse(converted), expected)
  assert.deepEqual(JSON.parse(fs.readFileSync(work, 'utf8')), { pending, notes })
  run(['--apply'])
  assert.equal(backups().length, 1)
  assert.equal(fs.readFileSync(yaml, 'utf8'), converted)

  old.settings.memorySchedule.frequency = 'high'
  fs.writeFileSync(yaml, stringify(old))
  run(['--apply'])
  assert.deepEqual(parse(fs.readFileSync(yaml, 'utf8')).settings.memorySchedule, { frequency: 'high' })
  fs.writeFileSync(yaml, 'llm: [private-fixture')
  run(['--apply'], 1)
  assert.equal(fs.readFileSync(yaml, 'utf8'), 'llm: [private-fixture')
  console.log('Verified preview, conversion, backups, repeat runs, validation and credential isolation.')
} finally {
  fs.rmSync(sandbox, { recursive: true, force: true })
}
