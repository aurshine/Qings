// Real Windows installer/update smoke test. Uses its own package ID, install
// directory and no shortcuts; never installs or uninstalls the user's Qings.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn, spawnSync } = require('node:child_process')
const { HttpSource, UpdateManager } = require('velopack')
const http = require('node:http')
const { buildInstaller, buildUninstaller } = require('./build-windows-installer.cjs')
const { resolvePackagingTools } = require('./packaging-tools.cjs')
const { prepareDelta } = require('./github-release.cjs')

const root = path.resolve(__dirname, '..')
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 180000 })
  assert(!result.error, result.error?.message)
  assert.equal(result.status, 0, `${command}: ${result.stdout}\n${result.stderr}`)
  return result.stdout
}
async function main() {
  assert.equal(process.platform, 'win32')
  const { dotnet, prefix } = resolvePackagingTools(root)
  const output = path.join(root, 'out/verification')
  fs.mkdirSync(output, { recursive: true })
  // An installation under a sandbox-labelled checkout can inherit Low integrity
  // and fail to register in HKCU even when the test runs from a desktop host.
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-velopack-engine-'))
  const id = `com.qings.verification.${path.basename(directory).slice(-6)}`
  const input = path.join(directory, 'input')
  const installed = path.join(directory, '中文安装 with spaces', 'Qings')
  fs.mkdirSync(input)
  run(path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
    ['/nologo', '/target:exe', `/out:${path.join(input, 'Probe.exe')}`, path.join(__dirname, 'fixtures/update-probe.cs')])
  const releases = []
  const installers = []
  for (const version of ['1.0.0', '1.0.1']) {
    const config = { appId: id, productName: id, version, mainExe: 'Probe.exe' }
    buildUninstaller(input, config)
    fs.writeFileSync(path.join(input, 'version.txt'), version)
    const output = path.join(directory, version)
    run(dotnet, [...prefix, 'pack', '--packId', id, '--packTitle', id, '--packVersion', version,
      '--packDir', input, '--outputDir', output, '--mainExe', 'Probe.exe', '--runtime', 'win-x64',
      '--delta', 'None', '--noPortable', '--shortcuts', 'None', '--skipVeloAppCheck'])
    releases.push(output)
    const rawSetup = path.join(output, fs.readdirSync(output).find(name => name.endsWith('Setup.exe')))
    installers.push(buildInstaller(rawSetup, path.join(directory, `Setup-${version}.exe`), config))
  }
  const previous = JSON.parse(fs.readFileSync(path.join(releases[0], 'releases.win.json'), 'utf8')).Assets[0]
  const repo = { slug: 'example/qings', url: 'https://github.com/example/qings' }
  // Keep Velopack's extracted archives and zstd output private to this run.
  const scratch = fs.mkdtempSync(path.join(output, 'delta-'))
  const env = { TEMP: process.env.TEMP, TMP: process.env.TMP }
  try {
    process.env.TEMP = process.env.TMP = scratch
    await prepareDelta({ repo, version: '1.0.1' }, releases[1], id, async url => {
      if (url === 'https://api.github.com/repos/example/qings/releases/latest') return Response.json({ tag_name: 'v1.0.0' })
      assert(url.startsWith(repo.url + '/releases/download/v1.0.0/'))
      return new Response(fs.readFileSync(path.join(releases[0], path.basename(url))))
    })
  } finally { Object.assign(process.env, env) }
  const updater = path.join(installed, 'Update.exe')
  const downloads = []
  let corruptDelta = false
  const routes = new Map()
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname
    const file = routes.get(pathname)
    if (!file) { response.writeHead(404); response.end(); return }
    if (file.endsWith('.nupkg')) downloads.push(path.basename(file))
    if (corruptDelta && file.endsWith('-delta.nupkg')) { response.end('corrupt delta'); return }
    response.end(fs.readFileSync(file))
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  const sourceUrl = '/releases/download/v1.0.1/'
  for (const name of fs.readdirSync(releases[1])) routes.set(sourceUrl + name, path.join(releases[1], name))
  try {
    const occupied = path.join(directory, 'user-project')
    fs.mkdirSync(occupied)
    fs.writeFileSync(path.join(occupied, 'manuscript.md'), 'keep')
    const rejected = spawnSync(installers[0], ['--silent', '--installto', occupied], { windowsHide: true })
    assert.equal(rejected.status, 1)
    assert.equal(fs.readFileSync(path.join(occupied, 'manuscript.md'), 'utf8'), 'keep')
    run(installers[0], ['--silent', '--installto', installed])
    const current = path.join(installed, 'current')
    assert.equal(fs.readFileSync(path.join(current, 'version.txt'), 'utf8'), '1.0.0')
    assert.match(run(path.join(current, 'Probe.exe'), []), /verification probe/)
    assert(fs.existsSync(path.join(installed, `Uninstall-${id}.exe`)), 'Named uninstaller missing from install root')
    const active = spawn(path.join(current, 'Probe.exe'), ['--hold'], { windowsHide: true })
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Probe did not start')), 10000)
        active.stdout.once('data', () => { clearTimeout(timer); resolve() })
        active.once('error', error => { clearTimeout(timer); reject(error) })
      })
      assert.equal(spawnSync(installers[1], ['--silent'], { windowsHide: true }).status, 1, 'Installer stopped a running app')
      assert.equal(spawnSync(path.join(installed, `Uninstall-${id}.exe`), ['--silent'], { windowsHide: true }).status, 1, 'Uninstaller stopped a running app')
      assert.equal(active.exitCode, null)
    } finally {
      const closed = new Promise(resolve => active.once('exit', resolve))
      active.kill()
      await closed
    }
    // Re-running the installer restores the custom directory from Velopack's
    // registry entry; it must neither fall back to LocalAppData nor relocate.
    run(installers[0], ['--silent'])
    const relocation = spawnSync(installers[1], ['--silent', '--installto', path.join(directory, 'second-copy')], { windowsHide: true })
    assert.equal(relocation.status, 1)
    assert(!fs.existsSync(path.join(directory, 'second-copy')))
    const userData = path.join(directory, 'user-data.txt')
    fs.writeFileSync(userData, 'settings and project data')
    const locator = {
      RootAppDir: installed, UpdateExePath: updater, PackagesDir: path.join(installed, 'packages'),
      ManifestPath: path.join(current, 'sq.version'), CurrentBinaryDir: current, IsPortable: false,
    }
    const options = { ExplicitChannel: 'win', MaximumDeltasBeforeFallback: 1, AllowVersionDowngrade: false }
    const fallbackDir = path.join(directory, 'fallback')
    fs.mkdirSync(fallbackDir)
    fs.copyFileSync(path.join(releases[0], previous.FileName), path.join(fallbackDir, previous.FileName))
    const fallback = new UpdateManager(new HttpSource(baseUrl + sourceUrl), options, { ...locator, PackagesDir: fallbackDir })
    const broken = await fallback.checkForUpdatesAsync()
    const deltaName = `${id}-1.0.1-from-1.0.0-delta.nupkg`
    assert.equal(broken.DeltasToTarget[0]?.FileName, deltaName)
    corruptDelta = true
    await fallback.downloadUpdateAsync(broken)
    assert.deepEqual(downloads.splice(0), [deltaName, broken.TargetFullRelease.FileName])
    assert.deepEqual(fs.readFileSync(path.join(fallbackDir, broken.TargetFullRelease.FileName)),
      fs.readFileSync(path.join(releases[1], broken.TargetFullRelease.FileName)))
    corruptDelta = false
    const manager = new UpdateManager(new HttpSource(baseUrl + sourceUrl), options, locator)
    const candidate = await manager.checkForUpdatesAsync()
    assert.equal(candidate.TargetFullRelease.Version, '1.0.1')
    await manager.downloadUpdateAsync(candidate)
    assert.deepEqual(downloads.splice(0), [deltaName], 'A valid delta must not transfer the full package')
    fs.writeFileSync(path.join(current, 'obsolete.txt'), 'must disappear')
    const packageFile = path.join(locator.PackagesDir, candidate.TargetFullRelease.FileName)
    run(updater, ['apply', '--silent', '--norestart', '--package', packageFile])
    assert.equal(fs.readFileSync(path.join(current, 'version.txt'), 'utf8'), '1.0.1')
    assert.equal(fs.existsSync(path.join(current, 'obsolete.txt')), false)
    assert.equal(fs.readFileSync(userData, 'utf8'), 'settings and project data')
    assert.match(run(path.join(current, 'Probe.exe'), []), /verification probe/)
    assert(fs.existsSync(path.join(installed, `Uninstall-${id}.exe`)), 'Update removed the named uninstaller')
    // A broken update must be rejected while the installed version stays usable.
    const bad = path.join(directory, 'corrupt')
    fs.mkdirSync(bad)
    const feed = JSON.parse(fs.readFileSync(path.join(releases[1], 'releases.win.json'), 'utf8'))
    feed.Assets = feed.Assets.filter(asset => asset.Type === 'Full')
    feed.Assets[0].Version = '1.0.2'
    feed.Assets[0].FileName = `${id}-1.0.2-full.nupkg`
    fs.writeFileSync(path.join(bad, 'releases.win.json'), JSON.stringify(feed))
    fs.writeFileSync(path.join(bad, feed.Assets[0].FileName), 'corrupted archive')
    for (const name of fs.readdirSync(bad)) routes.set('/releases/download/v1.0.2/' + name, path.join(bad, name))
    const badManager = new UpdateManager(new HttpSource(baseUrl + '/releases/download/v1.0.2/'), undefined, locator)
    const badCandidate = await badManager.checkForUpdatesAsync()
    await assert.rejects(badManager.downloadUpdateAsync(badCandidate))
    assert.equal(fs.readFileSync(path.join(current, 'version.txt'), 'utf8'), '1.0.1')
    assert.match(run(path.join(current, 'Probe.exe'), []), /verification probe/)
    run(path.join(installed, `Uninstall-${id}.exe`), ['--silent'])
    const deadline = Date.now() + 15000
    while (fs.existsSync(path.join(current, 'Probe.exe'))) {
      assert(Date.now() < deadline, 'Named uninstaller did not remove installed application')
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.equal(fs.readFileSync(userData, 'utf8'), 'settings and project data')
    console.log(`Verified custom-path install, remembered path, delta-only download, corrupt delta fallback, 1.0.0 → 1.0.1 replacement, named uninstaller survival and execution, external data preservation and corrupt HTTP package rejection. Evidence: ${directory}`)
  } finally {
    try { if (fs.existsSync(updater)) run(updater, ['uninstall', '--silent']) }
    finally { await new Promise(resolve => server.close(resolve)) }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
