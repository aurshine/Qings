const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { builtinModules } = require('node:module')

const root = path.resolve(__dirname, '..')
const resourceAdapters = new Set(['chat', 'files', 'manuscripts', 'project', 'sketches', 'skills', 'publish-resource-mutation']
  .map(name => `src/main/ipc/${name}.ts`))
const vfsConsumers = new Set([
  'manuscript-service', 'file-tree-service', 'memory-service', 'plot-service', 'skill-service', 'vfs-statistics', 'resource-mutation',
  'resource-validation', 'search/project-search-service',
].map(name => `src/main/project/${name}.ts`).concat('src/main/llm/registry/skill-registry.ts'))
const desktopUtilities = new Set(['atomic-write', 'replace-resource-file', 'content-hash', 'debug-log', 'path-containment']
  .map(name => `src/main/desktop/${name}`))
const rendererFeature = /^(src\/renderer\/src\/features\/[^/]+)(?:\/|$)/

function files(directory) {
  return fs.readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap(entry => {
    const file = `${directory}/${entry.name}`
    return entry.isDirectory() ? files(file) : /\.(ts|tsx)$/.test(file) ? [file] : []
  })
}

function importTarget(file, specifier) {
  const target = specifier.split('?')[0]
  if (target.startsWith('.')) return path.posix.join(path.posix.dirname(file), target).replace(/\.[cm]?[jt]sx?$/, '')
  return target
}

for (const file of files('src')) {
  const source = fs.readFileSync(path.join(root, file), 'utf8')
  for (const match of source.matchAll(/\b(?:from\s*|import\s*\(?\s*|require\s*\()\s*['"]([^'"]+)['"]/g)) {
    const specifier = match[1]
    const target = importTarget(file, specifier)
    const browserSide = file.startsWith('src/renderer/') || file.startsWith('src/shared/')
    if (file.startsWith('src/main/project/vfs/')) {
      assert(target.startsWith('src/main/project/vfs/') || specifier.startsWith('node:') || specifier === 'yaml',
        'Independent VFS imports project implementation: ' + file + ' -> ' + target)
    } else {
      assert(!target.startsWith('src/main/project/vfs/'), 'Consumer imports VFS internals: ' + file + ' -> ' + target)
    }
    if (vfsConsumers.has(file) || resourceAdapters.has(file) || file.startsWith('src/main/llm/tools/')) {
      assert(!/^(?:node:)?fs(?:\/promises)?$/.test(specifier) && specifier !== 'write-file-atomic'
        && !target.endsWith('/project-path-guard') && !target.endsWith('/desktop/atomic-write') && !target.endsWith('/desktop/replace-resource-file'),
      'Resource consumer bypasses VFS storage: ' + file + ' -> ' + target)
    }
    if (resourceAdapters.has(file)) {
      assert(!['vfs', 'project-vfs', 'project-commit'].some(name => target === `src/main/project/${name}`)
        && !target.startsWith('src/main/project/search/'), `Resource IPC bypasses its domain service: ${file} -> ${target}`)
    }
    if (file === 'src/main/desktop/project-context.ts' && target.startsWith('src/main/project/')) {
      assert.equal(target, 'src/main/project/project-lifecycle', `Project context manages a project resource directly: ${target}`)
    }
    if (file.startsWith('src/main/ipc/')) {
      assert(!target.startsWith('src/main/llm/conversation/'), `IPC bypasses the public conversation entry: ${file} -> ${target}`)
    }
    if (file === 'src/main/ipc/settings.ts') {
      assert(!['src/main/desktop/secretStore', 'src/main/project/ai-settings-store', 'src/main/project/llm-config-store',
        'src/main/project/model-config-store', 'src/main/llm/models/project-model-runtime'].includes(target),
      `Settings IPC bypasses the model-settings entry: ${target}`)
    }
    if (browserSide) {
      assert(!target.startsWith('src/main/') && !target.startsWith('src/preload/'), `${file} crosses a process boundary: ${target}`)
      assert(!specifier.startsWith('node:') && !builtinModules.includes(specifier) && specifier !== 'electron', `${file} imports a privileged API: ${specifier}`)
      assert(!target.includes('@earendil-works/'), `${file} exposes an Agent SDK type or implementation: ${specifier}`)
    }
    const feature = target.match(rendererFeature)?.[1]
    if (feature && !file.startsWith(feature + '/')) {
      const sourceFeature = file.match(rendererFeature)?.[1]
      assert(!sourceFeature, `Feature imports a sibling implementation: ${file} -> ${target}`)
      assert(file === 'src/renderer/src/App.tsx' || file.startsWith('src/renderer/src/workbench/'), `Shared renderer code depends on a feature: ${file} -> ${target}`)
      assert(target === feature || target === 'src/renderer/src/features/chat/lifecycle', `Workbench bypasses a feature entry: ${file} -> ${target}`)
    }
    if (file.startsWith('src/shared/')) assert(!target.startsWith('src/renderer/'), `Shared contracts depend on the UI: ${file}`)
    if (file.startsWith('src/main/') || file.startsWith('src/preload/')) {
      assert(!target.startsWith('src/renderer/'), `Main/preload depends on the renderer: ${file} -> ${target}`)
      assert(!file.startsWith('src/preload/') || !target.startsWith('src/main/'), `Preload bypasses IPC: ${file} -> ${target}`)
    }
    if (file.startsWith('src/main/project/') || file.startsWith('src/main/sessions/')) {
      assert(!target.startsWith('src/main/llm/') && !target.startsWith('src/main/ipc/'), `Persistence depends on orchestration: ${file}`)
      assert(specifier !== 'electron' && (!target.startsWith('src/main/desktop/') || desktopUtilities.has(target)),
        `Persistence depends on desktop state or transport: ${file} -> ${target}`)
    }
    if (file.startsWith('src/main/llm/tools/common/')) {
      assert(!target.startsWith('src/main/llm/tools/') || target.startsWith('src/main/llm/tools/common/'), `Tool helper depends on a tool entry: ${file} -> ${target}`)
      assert(!target.endsWith('/registry/tool-registry'), `Tool helper depends on tool registration: ${file}`)
    }
    if (file === 'src/main/llm/subagents/subagent-runtime.ts') {
      assert(!target.startsWith('src/main/llm/subagents/upstream/') && !target.endsWith('/tools/subagent'), `Subagent runtime depends on dispatch/registration: ${file} -> ${target}`)
    }
    if (file.startsWith('src/main/llm/')) {
      assert(!target.startsWith('src/main/ipc/') && !target.endsWith('/desktop/project-context') && !target.endsWith('/desktop/window'), `LLM depends on desktop state or transport: ${file}`)
    }
    if (file === 'src/main/llm/conversation/chat-run.ts') {
      assert(!/^src\/main\/llm\/(?:runtime|registry|tools|models)\//.test(target) && !target.startsWith('@earendil-works/'),
        `Chat handler bypasses its turn/session boundary: ${target}`)
    }
    if (file === 'src/main/llm/runtime/runtime-config.ts') {
      assert(!target.startsWith('src/main/project/'), `AI configuration initializes project resources: ${target}`)
    }
  }
}

const preload = fs.readFileSync(path.join(root, 'src/preload/index.ts'), 'utf8')
const channels = [...preload.matchAll(/ipcRenderer.invoke\('([^']+)'/g)].map(match => match[1])
const handlers = files('src/main/ipc').flatMap(file => [...fs.readFileSync(path.join(root, file), 'utf8').matchAll(/handleTrustedIpc\('([^']+)'/g)].map(match => match[1]))
assert.equal(new Set(handlers).size, handlers.length, 'Duplicate IPC handler registration')
assert.deepEqual([...new Set(channels)].sort(), handlers.sort(), 'Preload and trusted handlers disagree')
console.log('Verified process and feature boundaries, resource and conversation entry points, and exact preload/IPC channel coverage.')
