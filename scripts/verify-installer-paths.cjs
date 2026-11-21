const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { compiler } = require('./build-windows-installer.cjs')

assert.equal(process.platform, 'win32')
const root = path.resolve(__dirname, '..')
const output = path.join(root, 'out/verification')
fs.mkdirSync(output, { recursive: true })
const directory = fs.mkdtempSync(path.join(output, 'installer-paths-'))
const executable = path.join(directory, 'PathsProbe.exe')
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30000 })
  assert(!result.error, result.error?.message)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  return result.stdout
}
run(compiler(), ['/nologo', '/target:exe', '/platform:x64', '/main:InstallerPathsProbe', `/out:${executable}`,
  `/win32manifest:${path.join(root, 'build/windows-installer/app.manifest')}`,
  '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', '/reference:System.Xml.Linq.dll',
  path.join(root, 'build/windows-installer/InstallPaths.cs'), path.join(root, 'build/windows-installer/Installer.cs'), path.join(root, 'build/windows-installer/InstallerTheme.cs'),
  `/resource:${path.join(root, 'build/qings.png')},brand.png`,
  path.join(root, 'scripts/fixtures/installer-paths-probe.cs')])
for (const mode of ['system', 'unaware']) {
  const capture = path.join(directory, mode)
  fs.mkdirSync(capture)
  const awarenessArgs = mode === 'unaware' ? ['--unaware'] : []
  console.log(run(executable, [capture, `com.qings.paths.${path.basename(directory).slice(-6)}.${mode}`, ...awarenessArgs]).trim())
  const artifactIndex = process.argv.indexOf('--artifact')
  if (artifactIndex >= 0) {
    assert(process.argv[artifactIndex + 1], '--artifact requires an installer executable')
    console.log(run(executable, ['--artifact', path.resolve(process.argv[artifactIndex + 1]), capture, ...awarenessArgs]).trim())
  }
}
console.log(`Installer screenshots: ${directory}`)
const artifactIndex = process.argv.indexOf('--artifact')
if (artifactIndex >= 0) {
  const liveProbe = path.join(directory, 'WindowProbe.exe')
  run(compiler(), ['/nologo', '/target:exe', '/platform:x64', `/out:${liveProbe}`,
    `/win32manifest:${path.join(root, 'build/windows-installer/app.manifest')}`,
    '/reference:System.Drawing.dll', path.join(root, 'scripts/fixtures/installer-window-probe.cs')])
  console.log(run(liveProbe, [path.resolve(process.argv[artifactIndex + 1]), path.join(directory, 'packaged-window.json')]).trim())
}
