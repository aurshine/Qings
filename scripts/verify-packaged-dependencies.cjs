const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const asar = require('@electron/asar')

// Audit the actual release archive, including files moved to app.asar.unpacked.
// Do not infer release contents from package.json or the builder configuration.
const directory = path.resolve(process.argv[2] || 'dist/win-unpacked')
const arch = process.argv[3] || 'x64'
const archive = path.join(directory, 'resources/app.asar')
const packagedManifest = JSON.parse(asar.extractFile(archive, 'package.json').toString('utf8'))
assert.equal(packagedManifest.version, require('../package.json').appVersion)
const entries = new Map()
function visit(tree, prefix = '') {
  for (const [name, entry] of Object.entries(tree)) {
    if (entry.files) visit(entry.files, `${prefix}${name}/`)
    else entries.set(prefix + name, entry)
  }
}
visit(asar.getRawHeader(archive).header.files)

const failures = []
for (const name of entries.keys()) {
  if (name !== 'package.json' && !/^(?:node_modules\/|out\/(?:main|preload|renderer)\/)/.test(name)) {
    failures.push(`Development artifact leaked into release: ${name}`)
  }
  if (/^node_modules\/(?:@monaco-editor\/|@tanstack\/react-virtual\/|@tiptap\/|monaco-editor\/|lucide-react\/|react(?:-dom|-markdown)?\/|recharts\/|katex\/|rehype-(?:katex|sanitize)\/|remark-math\/)/.test(name)) {
    failures.push(`Renderer dependency duplicated in release: ${name}`)
  }
  const esbuild = name.match(/(?:^|\/)node_modules\/@esbuild\/([^/]+)\//)
  if (esbuild && esbuild[1] !== `win32-${arch}`) failures.push(`Foreign esbuild platform: ${name}`)
  if (/node_modules\/(?:@huggingface\/|@orama\/|onnxruntime)/.test(name)) failures.push('Removed search dependency in release: ' + name)
  if (/^node_modules\/velopack\/lib\/native\//.test(name) && !name.endsWith('/velopack_nodeffi_win_x64_msvc.node')) {
    failures.push(`Foreign updater binary: ${name}`)
  }
}
assert.equal(failures.length, 0, failures.slice(0, 12).join('\n') + `\nTotal forbidden files: ${failures.length}`)

function present(name, unpacked = false) {
  const entry = entries.get(name)
  assert(entry?.size > 0, `Required release file missing/empty: ${name}`)
  if (unpacked) {
    assert.equal(entry.unpacked, true, `Native executable must be unpacked: ${name}`)
    assert.equal(fs.statSync(path.join(archive + '.unpacked', name)).size, entry.size)
  }
}
present('out/main/index.mjs')
present('out/renderer/index.html')
present('out/preload/index.js')
present('node_modules/@earendil-works/pi-coding-agent/dist/index.js')
present('node_modules/@earendil-works/pi-agent-core/dist/index.js')
// Electron Builder omits peers that are not production dependencies.
present('node_modules/@mastra/memory/dist/index.js')
present('node_modules/@mastra/core/dist/index.js')
// remark-gfm is also required by Mastra's production dependency chat.
const dependencies = name => JSON.parse(asar.extractFile(archive, path.join('node_modules', name, 'package.json'))).dependencies
assert(dependencies('@mastra/core').chat && dependencies('chat')['remark-gfm'])
present('node_modules/remark-gfm/index.js')
assert.deepEqual([...entries.keys()].filter(name => name.endsWith('node_modules/remark-gfm/package.json')),
  ['node_modules/remark-gfm/package.json'])
assert(fs.statSync(path.join(directory, 'resources/prompts/memory-agent.md')).size > 0)
// Pi 1.3 uses jiti for extension loading; esbuild is only a development dependency.
present('node_modules/jiti/lib/jiti.mjs')
present('node_modules/jiti/dist/jiti.cjs')
present('node_modules/jiti/dist/babel.cjs')
present('node_modules/velopack/lib/native/velopack_nodeffi_win_x64_msvc.node', true)
present('node_modules/@koromix/koffi-win32-x64/win32_x64/koffi.node', true)
assert(fs.statSync(path.join(directory, 'resources/licenses/velopack.txt')).size > 0)
assert.equal(fs.existsSync(path.join(directory, 'resources/models')), false, 'Removed search models must not ship')
assert.equal(fs.existsSync(path.join(directory, 'resources/ai/subagents')), false, 'Removed subagent roles must not ship')
assert.equal([...entries.keys()].some(name => /^out\/main\/pi-subagent-/.test(name)), false, 'Removed subagent process entries must not ship')

function physicalSize(location) {
  if (!fs.existsSync(location)) return 0
  const stat = fs.lstatSync(location)
  if (stat.isSymbolicLink()) return 0
  if (stat.isFile()) return stat.size
  return fs.readdirSync(location).reduce((sum, name) => sum + physicalSize(path.join(location, name)), 0)
}
const mib = bytes => +(bytes / 2 ** 20).toFixed(2)
console.log(JSON.stringify({
  directory,
  applicationMiB: mib(physicalSize(directory)),
  archiveMiB: mib(fs.statSync(archive).size),
  nativeFilesMiB: mib(physicalSize(archive + '.unpacked')),
}))
console.log('Verified release runtime entries and jiti loader; no removed search models/dependencies, duplicate renderer packages or foreign binaries.')
