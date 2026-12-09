const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
require('./register-typescript.cjs')

let currentProject = null
const { configureLogProjectProvider, formatBeijingTimestamp, logInfo, logWarn, logError, withProjectLogContext } = require('../src/main/desktop/debug-log.ts')
configureLogProjectProvider(() => currentProject)
const { redactDiagnostic } = require('../src/shared/diagnostic-text.ts')
assert.equal(require.cache[require.resolve('../src/main/desktop/project-context.ts')], undefined, 'Logger initialization must not load desktop project state')
assert.equal(redactDiagnostic('response hit the output token limit'), 'response hit the output token limit')
for (const text of ['token=private-value', 'password: private-value', '"secret":"private-value"', 'authorization: Bearer private-value']) assert.equal(redactDiagnostic(text).includes('private-value'), false)
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-debug-log-'))
const originalInfo = console.info
const originalWarn = console.warn
const originalError = console.error
const OriginalDate = Date
const originalSetInterval = global.setInterval
let now = '2026-10-14T15:59:59.000Z'
let cleanup
let timerCount = 0
const directory = path.join(root, 'logs')
const logPath = name => path.join(directory, name)

async function main() {
try {
  console.info = console.warn = console.error = () => {}
  global.Date = class extends OriginalDate {
    constructor(...args) { super(...(args.length ? args : [now])) }
    static now() { return new OriginalDate(now).getTime() }
  }
  global.setInterval = (callback, delay) => {
    assert.equal(delay, 60 * 60 * 1000)
    cleanup = callback
    timerCount += 1
    return { unref() {} }
  }
  assert.equal(formatBeijingTimestamp(new Date('2026-01-01T00:00:00.000Z')), '2026-01-01T08:00:00.000+08:00')
  assert.equal(formatBeijingTimestamp(new Date('2026-09-24T18:00:00.000Z')), '2026-09-25T02:00:00.000+08:00')
  fs.mkdirSync(directory, { recursive: true })
  for (const name of ['qings.2026-09-14.log', 'qings.2026-09-14.2.log', 'qings.2026-09-15.log', 'keep.txt']) {
    fs.writeFileSync(logPath(name), `existing ${name}\n`)
  }
  fs.mkdirSync(logPath('qings.2026-01-01.log'))
  withProjectLogContext(root, () => {
    logInfo('check.start', { requestId: 'request-1', content: '<omitted>' })
    logWarn('check.warning', { reason: 'retry' })
    logError('check.failure', new Error('Bearer private-value'), { apiKey: 'private-value' })
  })
  const log = fs.readFileSync(logPath('qings.2026-10-14.log'), 'utf8')
  assert.match(log, /\+08:00 \[INFO\] \[check\.start\]/)
  assert.match(log, /\+08:00 \[WARN\] \[check\.warning\]/)
  assert.match(log, /\+08:00 \[ERROR\] \[check\.failure\]/)
  assert.match(log, /request-1/)
  assert.doesNotMatch(log, /private-value/)
  assert(!fs.existsSync(logPath('qings.2026-09-14.log')))
  assert(!fs.existsSync(logPath('qings.2026-09-14.2.log')))
  assert(fs.existsSync(logPath('qings.2026-09-15.log')), 'Keep today and the preceding 29 days')
  assert(fs.existsSync(logPath('keep.txt')))
  assert(fs.statSync(logPath('qings.2026-01-01.log')).isDirectory())

  now = '2026-10-14T16:00:00.000Z'
  withProjectLogContext(root, () => logInfo('check.midnight'))
  assert.equal(fs.readFileSync(logPath('qings.2026-10-14.log'), 'utf8'), log)
  assert.match(fs.readFileSync(logPath('qings.2026-10-15.log'), 'utf8'), /^2026-10-15T00:00:00.000\+08:00/)
  assert(!fs.existsSync(logPath('qings.2026-09-15.log')), 'Expire the boundary day after midnight')

  const full = Buffer.alloc(2 * 1024 * 1024, 'x')
  fs.writeFileSync(logPath('qings.2026-10-15.log'), full)
  withProjectLogContext(root, () => logInfo('check.rollover'))
  assert.deepEqual(fs.readFileSync(logPath('qings.2026-10-15.log')), full)
  assert.match(fs.readFileSync(logPath('qings.2026-10-15.1.log'), 'utf8'), /check.rollover/)
  fs.writeFileSync(logPath('qings.2026-10-15.1.log'), full)
  withProjectLogContext(root, () => logInfo('check.secondPart'))
  assert.deepEqual(fs.readFileSync(logPath('qings.2026-10-15.1.log')), full)
  assert.match(fs.readFileSync(logPath('qings.2026-10-15.2.log'), 'utf8'), /check.secondPart/)

  // Reload the logger to verify restart appends to the last part without overwriting it.
  const loggerPath = require.resolve('../src/main/desktop/debug-log.ts')
  delete require.cache[loggerPath]
  const restarted = require(loggerPath)
  restarted.configureLogProjectProvider(() => currentProject)
  restarted.withProjectLogContext(root, () => restarted.logInfo('check.restart'))
  assert.match(fs.readFileSync(logPath('qings.2026-10-15.2.log'), 'utf8'), /check.secondPart[\s\S]*check.restart/)
  assert.equal(timerCount, 2, 'One unreferenced cleanup timer per logger instance')

  const secondRoot = path.join(root, 'second-project')
  fs.mkdirSync(secondRoot)
  currentProject = secondRoot
  logInfo('check.currentProject')
  const secondFile = path.join(secondRoot, 'logs', 'qings.2026-10-15.log')
  assert.match(fs.readFileSync(secondFile, 'utf8'), /check.currentProject/)
  withProjectLogContext(root, () => logInfo('check.boundProject'))
  assert.doesNotMatch(fs.readFileSync(secondFile, 'utf8'), /check.boundProject/)
  await Promise.all([
    withProjectLogContext(root, async () => { await new Promise(setImmediate); logInfo('check.concurrentFirst') }),
    withProjectLogContext(secondRoot, async () => { await Promise.resolve(); logInfo('check.concurrentSecond') }),
    withProjectLogContext(null, async () => { await new Promise(setImmediate); logInfo('check.concurrentConsole') }),
  ])
  assert.match(fs.readFileSync(logPath('qings.2026-10-15.2.log'), 'utf8'), /check.concurrentFirst/)
  assert.doesNotMatch(fs.readFileSync(logPath('qings.2026-10-15.2.log'), 'utf8'), /check.concurrentSecond|check.concurrentConsole/)
  assert.match(fs.readFileSync(secondFile, 'utf8'), /check.concurrentSecond/)
  assert.doesNotMatch(fs.readFileSync(secondFile, 'utf8'), /check.concurrentFirst|check.concurrentConsole/)
  const before = fs.readFileSync(secondFile, 'utf8')
  withProjectLogContext(null, () => logInfo('check.consoleOnly'))
  assert.equal(fs.readFileSync(secondFile, 'utf8'), before)
  const redirected = path.join(root, 'redirected-project')
  fs.mkdirSync(redirected)
  fs.symlinkSync(path.dirname(secondFile), path.join(redirected, 'logs'), 'junction')
  withProjectLogContext(redirected, () => logInfo('check.redirectedLogs'))
  assert.equal(fs.readFileSync(secondFile, 'utf8'), before)

  // No new log writes: the hourly task still removes expired logs from the active project.
  now = '2026-11-14T00:00:00.000Z'
  cleanup()
  assert(!fs.existsSync(secondFile))
  assert(fs.existsSync(logPath('qings.2026-10-15.2.log')), 'Do not periodically touch released projects')
  currentProject = root
  cleanup()
  assert(!fs.existsSync(logPath('qings.2026-10-15.2.log')))
  currentProject = null
  assert.doesNotThrow(() => cleanup())

  // Cleanup errors must not prevent new diagnostic entries from being written.
  now = '2026-11-15T00:00:00.000Z'
  fs.writeFileSync(logPath('qings.2026-09-01.log'), 'locked')
  const originalUnlink = fs.unlinkSync
  const errors = []
  try {
    fs.unlinkSync = () => { throw new Error('locked log') }
    console.error = (...args) => errors.push(args)
    withProjectLogContext(root, () => logInfo('check.cleanupFailure'))
    assert.match(fs.readFileSync(logPath('qings.2026-11-15.log'), 'utf8'), /check.cleanupFailure/)
    assert(errors.length > 0)
  } finally { fs.unlinkSync = originalUnlink }
  console.log('Verified daily Beijing logs, 30-day retention, size parts, restart, idle cleanup, isolation, cleanup failures, and redaction.')
} finally {
  global.Date = OriginalDate
  global.setInterval = originalSetInterval
  console.info = originalInfo
  console.warn = originalWarn
  console.error = originalError
  fs.rmSync(root, { recursive: true, force: true })
}

}
main().catch(error => { console.error(error); process.exitCode = 1 })
