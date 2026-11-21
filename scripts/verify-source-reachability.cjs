const fs = require('fs')
const path = require('path')
const esbuild = require('esbuild')

const root = path.resolve(__dirname, '..')
const sourceRoot = path.join(root, 'src')

function collectSourceFiles(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name)
    if (entry.isDirectory()) collectSourceFiles(absolutePath, files)
    else if (/\.(?:ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) files.push(absolutePath)
  }
  return files
}

async function buildInputs(entryPoint, platform) {
  const result = await esbuild.build({
    absWorkingDir: root,
    entryPoints: [entryPoint],
    platform,
    bundle: true,
    packages: 'external',
    // Match Vite's local font assets while tracing CSS imports.
    loader: { '.otf': 'file', '.ttf': 'file', '.png': 'file' },
    write: false,
    metafile: true,
    outdir: 'out-reachability-check',
    logLevel: 'silent',
    plugins: [require('./module-path-fixture.cjs').modulePathPlugin()],
  })
  return Object.keys(result.metafile.inputs).map(file => path.resolve(root, file))
}

async function hasRuntimeCode(filePath) {
  const loader = filePath.endsWith('.tsx') ? 'tsx' : 'ts'
  const result = await esbuild.transform(fs.readFileSync(filePath, 'utf8'), { loader, format: 'esm' })
  return !/^\s*(?:export\s*\{\s*\};?)?\s*$/.test(result.code)
}

async function main() {
  const inputGroups = await Promise.all([
    buildInputs('src/main/index.ts', 'node'),
    buildInputs('src/main/project/search/resource-text-worker.ts', 'node'),
    buildInputs('src/main/desktop/pi-subagent-worker.ts', 'node'),
    buildInputs('src/main/llm/subagents/pi-subagent-extension.ts', 'node'),
    buildInputs('src/preload/index.ts', 'node'),
    buildInputs('src/renderer/src/main.tsx', 'browser'),
    buildInputs('src/renderer/src/themes/background-theme.worker.ts', 'browser'),
  ])
  const reachable = new Set(inputGroups.flat())
  const unreachable = []
  for (const filePath of collectSourceFiles(sourceRoot)) {
    if (!reachable.has(filePath) && await hasRuntimeCode(filePath)) {
      unreachable.push(path.relative(root, filePath))
    }
  }
  if (unreachable.length > 0) {
    throw new Error(`发现入口不可达的运行时代码：\n${unreachable.join('\n')}`)
  }
  console.log(`Verified runtime source reachability across ${reachable.size} bundled inputs.`)
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
