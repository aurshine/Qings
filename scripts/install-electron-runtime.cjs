const path = require('node:path')
const { spawnSync } = require('node:child_process')

const projectRoot = path.resolve(__dirname, '..')
const installerPath = path.join(projectRoot, 'node_modules', 'electron', 'install.js')
const environment = { ...process.env }
const proxyUrl = environment.HTTPS_PROXY
  || environment.https_proxy
  || environment.HTTP_PROXY
  || environment.http_proxy

if (proxyUrl && !environment.ELECTRON_GET_USE_PROXY) {
  environment.ELECTRON_GET_USE_PROXY = '1'
}

const result = spawnSync(process.execPath, [installerPath], {
  cwd: projectRoot,
  env: environment,
  stdio: 'inherit',
})

if (result.error) {
  throw result.error
}

process.exit(result.status ?? 1)
