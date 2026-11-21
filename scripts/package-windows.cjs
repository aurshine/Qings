const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const yaml = require('yaml')
const { default: finalize } = require('./finalize-windows-installer.cjs')
const { buildInstaller, buildUninstaller } = require('./build-windows-installer.cjs')
const { resolvePackagingTools } = require('./packaging-tools.cjs')
const { versionParts } = require('./release-version.cjs')

const root = path.resolve(__dirname, '..')
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} failed (${result.status})`)
}

function buildApplication(version, args) {
  run(process.execPath, [path.join(path.dirname(require.resolve('electron-vite/package.json')), 'bin/electron-vite.js'), 'build'])
  run(process.execPath, [require.resolve('electron-builder/out/cli/cli.js'), '--dir', ...args,
    `--config.extraMetadata.version=${version}`])
}

function packageArguments(configuration, version, directory, outputDirectory) {
  return ['pack', '--packId', configuration.appId, '--packVersion', version,
    '--packTitle', configuration.productName, '--mainExe', `${configuration.productName}.exe`,
    '--packDir', directory, '--outputDir', outputDirectory, '--runtime', 'win-x64',
    '--channel', 'win', '--delta', 'None', '--noPortable', '--splashImage', path.join(root, configuration.icon)]
}

async function main() {
  const pkg = require('../package.json')
  const version = pkg.appVersion
  versionParts(version)
  if (process.argv.includes('--dir')) {
    buildApplication(version, [])
    return
  }
  if (process.platform !== 'win32') throw new Error('Windows releases must be built on Windows.')
  const tool = require('../.config/dotnet-tools.json').tools.vpk
  if (pkg.dependencies.velopack !== tool.version) throw new Error('Velopack runtime and packaging tool versions must match.')
  const configuration = yaml.parse(fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8'))
  const outputDirectory = path.join(root, configuration.directories.output, 'releases', version)
  if (fs.existsSync(outputDirectory) && fs.readdirSync(outputDirectory).length) {
    throw new Error(`Release directory is not empty: ${outputDirectory}. Preserve it before rebuilding; do not overwrite a distributed release.`)
  }
  const { dotnet, prefix } = resolvePackagingTools(root)
  run(dotnet, [...prefix, 'pack', '--help'])
  buildApplication(version, ['--win', '--x64'])
  const directory = path.join(root, configuration.directories.output, 'win-unpacked')
  const installerConfig = { ...configuration, version }
  buildUninstaller(directory, installerConfig)
  run(dotnet, [...prefix, ...packageArguments(configuration, version, directory, outputDirectory)])
  const installers = fs.readdirSync(outputDirectory).filter(name => /Setup\.exe$/i.test(name)).map(name => path.join(outputDirectory, name))
  if (installers.length !== 1) throw new Error('Expected exactly one Velopack Setup executable.')
  const installer = buildInstaller(installers[0], path.join(outputDirectory, `${configuration.productName}-${version}-Setup.exe`), installerConfig)
  const assetsFile = path.join(outputDirectory, 'assets.win.json')
  const assets = JSON.parse(fs.readFileSync(assetsFile, 'utf8'))
  for (const asset of assets) {
    if (asset.Type === 'Installer' && asset.RelativeFileName === path.basename(installers[0])) asset.RelativeFileName = path.basename(installer)
  }
  fs.writeFileSync(assetsFile, JSON.stringify(assets) + '\n')
  fs.unlinkSync(installers[0])
  await finalize({ outDir: outputDirectory, artifactPaths: [installer] })
  if (!fs.existsSync(path.join(outputDirectory, 'releases.win.json'))) throw new Error('Local update feed is missing.')
  fs.writeFileSync(path.join(outputDirectory, 'README.txt'),
    `Qings ${version}\r\n\r\n首次安装：保存文稿并关闭 Qings，运行本目录中的 Setup.exe 安装包，可浏览或输入安装位置。已有安装会自动沿用原目录。\r\n` +
    '旧 NSIS 版需先卸载旧程序，再安装新版；请保留独立的项目目录及用户数据。\r\n\r\n' +
    '新版升级：Qings 启动后会检查一次 GitHub 最新发布。在设置 → 关于 → 应用更新中也可手动检查、下载，准备完成后选择“保存并重启更新”。\r\n' +
    '仓库尚未配置或不存在时显示暂无新版本。安装包内不包含 GitHub 访问凭据。\r\n\r\n' +
    '卸载：保存文稿并关闭 Qings，然后运行安装根目录中的“Uninstall-Qings.exe”，或使用 Windows 已安装的应用。独立项目目录和用户设置保留。\r\n', 'utf8')
  console.log(`Windows release ready: ${outputDirectory}`)
}

module.exports = { packageArguments }
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
