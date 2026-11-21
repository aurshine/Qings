const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

const execute = promisify(execFile)

async function finalizeWindowsInstallers(context) {
  const installers = [...new Set(context.artifactPaths.filter(file => /\.exe$/i.test(file)))]
  if (!installers.length) return []
  if (process.platform !== 'win32') throw new Error('Windows installers must be finalized on Windows.')
  const outputDirectory = await fs.promises.realpath(context.outDir)
  const powershell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
  for (const installer of installers) {
    const stat = await fs.promises.lstat(installer)
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Expected an installer file: ${installer}`)
    const file = await fs.promises.realpath(installer)
    const relative = path.relative(outputDirectory, file)
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error(`Installer must be inside the build output directory: ${file}`)
    }
    try {
      const { stdout } = await execute(powershell, [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-File', path.join(__dirname, 'windows-installer-integrity.ps1'), '-InstallerPath', file
      ], { windowsHide: true })
      const result = JSON.parse(stdout.trim())
      if (result.integrity !== 8192 || !result.contentUnchanged || !result.daclUnchanged) {
        throw new Error(`Installer verification failed: ${stdout}`)
      }
      console.log(`Installer ready: ${file} (Medium integrity; content and access permissions unchanged)`)
    } catch (error) {
      throw new Error(`Cannot finalize installer ${file}. Run the Windows packaging command from a normal desktop terminal or an approved host build; a Low-integrity sandbox cannot raise the artifact label. ${error.stderr || error.message}`, { cause: error })
    }
  }
  // Keep electron-builder's original EXE and blockmap; do not add another format.
  return []
}

exports.default = finalizeWindowsInstallers
if (require.main === module) {
  if (process.argv.length < 3) {
    console.error('Usage: node scripts/finalize-windows-installer.cjs <installer.exe> [...]')
    process.exitCode = 1
  } else {
    finalizeWindowsInstallers({ outDir: path.dirname(path.resolve(process.argv[2])), artifactPaths: process.argv.slice(2) }).catch(error => {
      console.error(error.message)
      process.exitCode = 1
    })
  }
}
