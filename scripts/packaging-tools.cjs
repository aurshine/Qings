const fs = require('node:fs')
const path = require('node:path')

function resolvePackagingTools(root, env = process.env) {
  const localDotnet = path.join(root, 'out/tools/dotnet/dotnet.exe')
  const dotnet = env.QINGS_DOTNET || (fs.existsSync(localDotnet) ? localDotnet : 'dotnet')
  if (env.QINGS_VPK_DLL) return { dotnet, prefix: [path.resolve(env.QINGS_VPK_DLL)] }

  const expectedVersion = require(path.join(root, '.config/dotnet-tools.json')).tools.vpk.version
  // Prefer the matching extracted tool; older local downloads must not package a release.
  for (const name of ['vpk-latest', 'vpk']) {
    const directory = path.join(root, 'out/tools', name)
    const manifest = path.join(directory, 'vpk.nuspec')
    const dll = path.join(directory, 'tools/net8.0/any/vpk.dll')
    if (!fs.existsSync(manifest) || !fs.existsSync(dll)) continue
    const version = fs.readFileSync(manifest, 'utf8').match(/<version>([^<]+)<\/version>/)?.[1]
    if (version === expectedVersion) return { dotnet, prefix: [dll] }
  }
  return { dotnet, prefix: ['tool', 'run', 'vpk', '--'] }
}

module.exports = { resolvePackagingTools }
