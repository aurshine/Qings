const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const sources = path.join(root, 'build/windows-installer')
function xml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character])
}
function compiler() {
  return path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
}
function compile(output, config, entry, payload) {
  if (process.platform !== 'win32') throw new Error('Build the Windows installer on Windows.')
  const staging = path.join(root, 'out/installer-build')
  fs.mkdirSync(staging, { recursive: true })
  const work = fs.mkdtempSync(path.join(staging, 'compile-'))
  const settings = { Id: config.appId, Title: config.productName, Version: config.version,
    MainExe: config.mainExe || `${config.productName}.exe` }
  if (payload) settings.PayloadHash = crypto.createHash('sha256').update(fs.readFileSync(payload)).digest('hex')
  const configuration = path.join(work, 'installer.xml')
  fs.writeFileSync(configuration, `<Installer>${Object.entries(settings).map(([key, value]) => `<${key}>${xml(value)}</${key}>`).join('')}</Installer>`)
  const args = ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/utf8output',
    `/out:${output}`, `/win32manifest:${path.join(sources, 'app.manifest')}`,
    '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', '/reference:System.Xml.Linq.dll',
    `/resource:${configuration},installer.xml`, path.join(sources, 'InstallPaths.cs'), path.join(sources, 'InstallerTheme.cs'), path.join(sources, entry)]
  args.push(`/resource:${path.join(root, config.icon || 'build/qings.png')},brand.png`)
  const icon = path.join(root, config.win?.icon || 'build/qings.ico')
  args.push(`/win32icon:${icon}`)
  if (payload) args.push(`/resource:${payload},setup.exe`)
  const result = spawnSync(compiler(), args, { cwd: root, encoding: 'utf8', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Cannot compile Windows installer: ${result.stdout}\n${result.stderr}`)
  return output
}

function buildUninstaller(directory, config) {
  // Velopack's public execution-stub convention extracts this to the install
  // root on both installation and update, outside the replaceable current dir.
  return compile(path.join(directory, `Uninstall-${config.productName}_ExecutionStub.exe`), config, 'Uninstall.cs')
}

function buildInstaller(payload, output, config) {
  return compile(output, config, 'Installer.cs', payload)
}

module.exports = { buildInstaller, buildUninstaller, compiler }
