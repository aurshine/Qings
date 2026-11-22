const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const yaml = require('yaml')
require('./register-typescript.cjs')
fs.mkdirSync('out/verification', { recursive: true })
const profile = fs.mkdtempSync(path.resolve('out/verification/github-update-'))
let installed = true, portable = false, copying, copyError = false, applied = 0, requests = 0, downloads = 0
let status = 200, networkError = false, headers = new Headers(), responseError, metadata, checkSource, downloadSource
let reportProgress
let candidate = release('0.0.999')
function release(version) {
  return { TargetFullRelease: { PackageId: 'com.qings.app', Version: version,
    FileName: `com.qings.app-${version}-full.nupkg`, SHA256: 'a'.repeat(64), Size: 100 }, DeltasToTarget: [], IsDowngrade: false }
}
function validMetadata() {
  metadata = { tag_name: 'v' + candidate.TargetFullRelease.Version, draft: false, prerelease: false,
    assets: [{ name: 'releases.win.json' }, { name: candidate.TargetFullRelease.FileName }] }
}
validMetadata()
const originalLoad = Module._load
let AppUpdateService
try {
  Module._load = function (request, ...args) {
    if (request === 'electron') return {
      app: { isPackaged: true, getPath: () => profile },
      net: { fetch: async (url, options) => {
        requests++
        assert.equal(url, 'https://api.github.com/repos/example/qings/releases/latest')
        assert.equal(options.headers.Authorization, undefined)
        if (networkError) throw new Error('network unavailable')
        return { status, ok: status === 200, headers, json: async () => responseError ?? metadata }
      } },
    }
    if (request === './debug-log') return { logWarn() {} }
    if (request === 'velopack') return {
      HttpSource: class { constructor(url) { this.url = url } },
      UpdateManager: class {
        constructor(source, options) { if (!installed) throw new Error('Not installed'); this.source = source; this.options = options }
        isPortable() { return portable }
        getAppId() { return 'com.qings.app' }
        async checkForUpdatesAsync() { checkSource = this.source.url; assert.equal(this.options.AllowVersionDowngrade, false); return candidate }
        async downloadUpdateAsync(update, progress) {
          assert.equal(update, candidate)
          downloads++
          downloadSource = this.source.url
          reportProgress = progress
          await copying
          if (copyError) throw new Error('checksum mismatch')
        }
        waitExitThenApplyUpdate(update, silent, restart) { assert.equal(update, candidate); assert.equal(silent, false); assert.equal(restart, true); applied++ }
      },
    }
    return originalLoad.call(this, request, ...args)
  }
  ;({ AppUpdateService } = require('../src/main/desktop/app-update.ts'))
} finally { Module._load = originalLoad }

async function main() {
  const placeholder = new AppUpdateService('https://github.com/OWNER/REPOSITORY')
  assert.equal((await placeholder.check()).checked, true)
  assert.equal(requests, 0, 'Placeholder must not call a possibly unrelated repository')
  const service = new AppUpdateService('https://github.com/example/qings')
  assert.throws(() => service.apply(), /先下载/)
  await assert.rejects(service.download(), /先检查/)
  status = 404
  assert.equal((await service.check()).availableVersion, null)
  assert.equal(service.state().checked, true)
  for (const code of [403, 429, 500]) {
    status = code
    await assert.rejects(service.check(), /GitHub/)
    assert.equal(service.state().checked, false, 'Network/server errors must not look up to date')
  }
  status = 403
  await assert.rejects(service.check(), error => /无法检查更新/.test(error.message) && !/访问上限/.test(error.message))
  headers = new Headers({ 'x-ratelimit-remaining': '0' })
  await assert.rejects(service.check(), /访问上限/)
  headers = new Headers()
  responseError = { message: 'You have exceeded a secondary rate limit.' }
  await assert.rejects(service.check(), /访问上限/)
  responseError = undefined
  status = 429
  await assert.rejects(service.check(), /访问上限/)
  status = 200; networkError = true
  await assert.rejects(service.check(), /连接/)
  networkError = false
  for (const property of ['prerelease', 'draft']) {
    validMetadata(); metadata[property] = true
    assert.equal((await service.check()).availableVersion, null)
  }
  validMetadata(); metadata.assets = []
  await assert.rejects(service.check(), /清单/)
  validMetadata(); installed = false
  await assert.rejects(service.check(), /已安装/)
  installed = true; portable = true
  await assert.rejects(service.check(), /已安装/)
  portable = false
  for (const mutation of [
    update => { update.IsDowngrade = true },
    update => { update.TargetFullRelease.PackageId = 'another.app' },
    update => { update.TargetFullRelease.FileName = '../outside.nupkg' },
    update => { update.TargetFullRelease.SHA256 = 'invalid' },
  ]) {
    candidate = release('0.0.999'); validMetadata(); mutation(candidate)
    await assert.rejects(service.check(), /无效/)
  }
  candidate = release('0.0.999'); validMetadata()
  metadata.tag_name = 'v0.0.998'
  await assert.rejects(service.check(), /版本无效/)
  validMetadata()
  const savedCandidate = candidate
  candidate = null
  assert.equal((await service.check()).availableVersion, null, 'Already-installed/older latest must not downgrade')
  candidate = savedCandidate
  await service.check()
  assert.equal(checkSource, 'https://github.com/example/qings/releases/download/v0.0.999/')
  assert.equal(service.state().readyVersion, null)
  const downloadStates = []
  service.scheduleStartupCheck(state => downloadStates.push(state))
  copyError = true
  const failed = service.download()
  reportProgress(40)
  await assert.rejects(failed, /checksum/)
  assert.deepEqual(downloadStates.map(state => state.downloadProgress), [0, 40, null])
  assert.equal(service.state().readyVersion, null)
  assert.throws(() => service.apply(), /先下载/)
  copyError = false
  downloadStates.length = 0
  const reportFailedProgress = reportProgress
  let finish
  copying = new Promise(resolve => { finish = resolve })
  const pending = service.download()
  reportFailedProgress(90)
  reportProgress(65)
  assert.equal(service.state().downloadProgress, 65)
  reportProgress(100)
  assert.equal(service.state().readyVersion, null)
  await assert.rejects(service.check(), /正在处理/)
  await assert.rejects(service.download(), /正在处理/)
  metadata.tag_name = 'v0.0.1000'
  finish()
  assert.equal((await pending).downloadProgress, null)
  reportProgress(100)
  assert.deepEqual(downloadStates.map(state => state.downloadProgress), [0, 65, 100, null])
  assert.equal(downloadSource, checkSource, 'Check and download must stay on the selected tag')
  assert.equal(service.state().readyVersion, '0.0.999')
  service.apply(); assert.equal(applied, 1)
  assert.throws(() => service.apply(), /先下载/)

  const originalTimeout = global.setTimeout
  const timers = []
  const schedule = updateService => {
    try {
      global.setTimeout = (callback, delay) => { timers.push(callback); assert.equal(delay, 30000); return { unref() {} } }
      updateService.scheduleStartupCheck(() => {})
      updateService.scheduleStartupCheck(() => {})
    } finally { global.setTimeout = originalTimeout }
  }
  validMetadata()
  const automatic = new AppUpdateService('https://github.com/example/qings')
  schedule(automatic)
  assert.equal(timers.length, 1, 'Only one automatic check is scheduled per launch')
  const beforeDownloads = downloads
  timers[0]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(automatic.state().noticeVersion, '0.0.999')
  assert.equal(downloads, beforeDownloads, 'Automatic check must not download or restart')
  automatic.dismissNotice()
  assert.equal(automatic.state().noticeVersion, null)
  const nextLaunch = new AppUpdateService('https://github.com/example/qings')
  schedule(nextLaunch)
  await nextLaunch.check()
  assert.equal(nextLaunch.state().noticeVersion, null, 'Dismissed version must stay quiet across launches')
  assert.equal(nextLaunch.state().availableVersion, '0.0.999', 'Manual check still shows a dismissed version')
  const beforeRequests = requests
  timers[1]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(requests, beforeRequests, 'Manual check replaces the pending automatic check')
  candidate = release('0.0.1000'); validMetadata()
  await nextLaunch.check()
  assert.equal(nextLaunch.state().noticeVersion, '0.0.1000')

  const pkg = require('../package.json')
  assert.equal(pkg.dependencies.velopack, require('../.config/dotnet-tools.json').tools.vpk.version)
  const config = yaml.parse(fs.readFileSync('electron-builder.yml', 'utf8'))
  assert.equal(config.nsis, undefined)
  assert.equal(config.win.target[0].target, 'dir')
  const { packageArguments } = require('./package-windows.cjs')
  const args = packageArguments(config, pkg.appVersion, 'input with spaces', 'output with spaces')
  assert.equal(args[args.indexOf('--packVersion') + 1], pkg.appVersion)
  assert.equal(args[args.indexOf('--packId') + 1], config.appId)
  assert.equal(args[args.indexOf('--packDir') + 1], 'input with spaces')
  assert(args.includes('--noPortable'))
  const startupEvents = []
  try {
    const builder = {
      setAutoApplyOnStartup(value) { assert.equal(value, false); return this },
      run() { startupEvents.push('sdk') },
    }
    Module._load = function (request, ...args) {
      if (request === 'velopack') return { VelopackApp: { build: () => builder } }
      return originalLoad.call(this, request, ...args)
    }
    require('../src/main/desktop/installer-startup.ts')
  } finally { Module._load = originalLoad }
  assert.deepEqual(startupEvents, ['sdk'], 'Startup must run the SDK with automatic update application disabled')
  console.log('Verified GitHub latest-release checks, startup scheduling, quiet version notices, download validation, pinned sources and release contracts.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
