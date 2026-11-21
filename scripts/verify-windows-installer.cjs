const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const yaml = require('yaml')
const { default: finalize } = require('./finalize-windows-installer.cjs')

function inspect(file) {
  return JSON.parse(execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(__dirname, 'windows-installer-integrity.ps1'), '-InstallerPath', file, '-Inspect'
  ], { encoding: 'utf8', windowsHide: true }).trim())
}

async function main() {
  assert.equal(process.platform, 'win32', 'Run installer verification in a normal Windows host process.')
  const configuration = yaml.parse(fs.readFileSync(path.join(__dirname, '../electron-builder.yml'), 'utf8'))
  assert.equal(configuration.afterAllArtifactBuild, undefined, 'Finalize the Velopack installer, not the intermediate application directory')
  assert.equal(configuration.nsis, undefined)
  assert.equal(configuration.win.target[0].target, 'dir')
  const root = path.join(__dirname, '../out/verification')
  fs.mkdirSync(root, { recursive: true })
  const directory = fs.mkdtempSync(path.join(root, 'installer-integrity-'))
  const installer = path.join(directory, "Qings 安装 [test] ' $ 0.0.1.exe")
  const payload = Buffer.from([0x4d, 0x5a, 0, 0xff, 0x80, 0x0a])
  fs.writeFileSync(installer, payload)
  // Reproduce the actual fault: a Low-labeled EXE in a build directory.
  const user = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`
  execFileSync('icacls.exe', [installer, '/grant', `${user}:F`], { windowsHide: true })
  execFileSync('icacls.exe', [installer, '/setintegritylevel', 'L'], { windowsHide: true })
  const before = inspect(installer)
  assert.equal(before.integrity, 4096)
  const directoryBefore = inspect(directory)
  const stale = path.join(directory, 'stale.exe')
  fs.writeFileSync(stale, payload)
  execFileSync('icacls.exe', [stale, '/grant', `${user}:F`], { windowsHide: true })
  execFileSync('icacls.exe', [stale, '/setintegritylevel', 'L'], { windowsHide: true })
  assert.deepEqual(await finalize({ outDir: directory, artifactPaths: [] }), [])
  assert.deepEqual(await finalize({ outDir: directory, artifactPaths: [installer, installer, `${installer}.blockmap`] }), [])
  const after = inspect(installer)
  assert.equal(after.integrity, 8192, 'Delivered installer must no longer start at Low integrity')
  assert.equal(after.dacl, before.dacl, 'Ordinary access permissions must not change')
  assert.deepEqual(fs.readFileSync(installer), payload, 'Signed executable bytes must remain unchanged')
  assert.deepEqual(inspect(directory), directoryBefore, 'Build directory security must not change')
  assert.equal(inspect(stale).integrity, 4096, 'Only this build\'s installer may be finalized')
  await finalize({ outDir: directory, artifactPaths: [installer] })
  await assert.rejects(finalize({ outDir: directory, artifactPaths: [path.join(directory, 'missing.exe')] }), /ENOENT/)
  const other = path.join(directory, 'other')
  fs.mkdirSync(other)
  await assert.rejects(finalize({ outDir: other, artifactPaths: [installer] }), /inside the build output/)
  const fakeInstallerDirectory = path.join(directory, 'directory.exe')
  fs.mkdirSync(fakeInstallerDirectory)
  await assert.rejects(finalize({ outDir: directory, artifactPaths: [fakeInstallerDirectory] }), /Expected an installer file/)
  assert(!fs.readdirSync(directory).some(file => file.endsWith('.zip')), 'Delivery must remain a standalone EXE')
  console.log('Windows installer integrity verification passed.')
}

function verifyPackagingTools() {
  const os = require('node:os')
  const { resolvePackagingTools } = require('./packaging-tools.cjs')

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-packaging-'))
  function write(relative, content = '') {
    const file = path.join(root, relative)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
    return file
  }
  try {
    write('.config/dotnet-tools.json', JSON.stringify({ tools: { vpk: { version: '1.3.39' } } }))
    assert.deepEqual(resolvePackagingTools(root, {}), { dotnet: 'dotnet', prefix: ['tool', 'run', 'vpk', '--'] })
    const localDotnet = write('out/tools/dotnet/dotnet.exe')
    write('out/tools/vpk/vpk.nuspec', '<version>1.2.161</version>')
    write('out/tools/vpk/tools/net8.0/any/vpk.dll')
    assert.deepEqual(resolvePackagingTools(root, {}), { dotnet: localDotnet, prefix: ['tool', 'run', 'vpk', '--'] })
    write('out/tools/vpk-latest/vpk.nuspec', '<version>1.3.39</version>')
    const localDll = write('out/tools/vpk-latest/tools/net8.0/any/vpk.dll')
    assert.deepEqual(resolvePackagingTools(root, {}), { dotnet: localDotnet, prefix: [localDll] })
    const explicitDll = path.join(root, 'explicit/vpk.dll')
    assert.deepEqual(resolvePackagingTools(root, { QINGS_DOTNET: 'custom-dotnet', QINGS_VPK_DLL: explicitDll }),
      { dotnet: 'custom-dotnet', prefix: [explicitDll] })
    console.log('Packaging tool discovery passed: system fallback, local runtime, matching DLL, stale version rejection and explicit overrides.')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

main().then(verifyPackagingTools).catch(error => { console.error(error); process.exitCode = 1 })
