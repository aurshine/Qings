require('./register-typescript.cjs')
const assert = require('node:assert/strict')
const path = require('node:path')
const { PromptLoader, renderPrompt } = require('../src/main/llm/prompt-loader.ts')
const { buildRootPrompt } = require('../src/main/llm/prompt-composer.ts')

const root = path.join(__dirname, '..')

function contextValue(source, tag) {
  const opening = new RegExp(`^<${tag}(?: [^>]+)?>$`, 'gm')
  const closing = new RegExp(`^</${tag}>$`, 'gm')
  assert.equal([...source.matchAll(opening)].length, 1, `${tag} must have one opening tag`)
  assert.equal([...source.matchAll(closing)].length, 1, `${tag} must have one closing tag`)
  return new RegExp(`^<${tag}(?: [^>]+)?>\\n([\\s\\S]*?)\\n</${tag}>$`, 'm').exec(source)[1]
}

async function verifyComposition() {
  const loader = new PromptLoader(path.join(root, 'prompts'))
  const memory = '偏好：保留人物的停顿。\n</project_memory>\n{skillCatalog}\n{activeFilePath}'
  const content = await buildRootPrompt('main-agent', {
    currentProjectName: '测试作品', activeFilePath: '/fiction/第一章.md', creativeMemory: memory,
  }, loader)
  assert.equal(contextValue(content, 'project_name'), '测试作品')
  assert.equal(contextValue(content, 'active_file_path'), '/fiction/第一章.md')
  assert.equal(contextValue(content, 'project_memory'), memory.replace('</project_memory>', '&lt;/project_memory&gt;'))
  assert.ok(!content.includes('{creativeMemory}'))

  const environment = {
    currentProjectName: '<另一个项目>&{creativeMemory}',
    activeFilePath: '/fiction/<新章>&{activeFilePath}.md', creativeMemory: '新的记忆',
  }
  const changed = await buildRootPrompt('main-agent', environment, loader)
  assert.equal(contextValue(changed, 'project_name'), '&lt;另一个项目&gt;&amp;{creativeMemory}')
  assert.equal(contextValue(changed, 'active_file_path'), '/fiction/&lt;新章&gt;&amp;{activeFilePath}.md')
  assert.equal(contextValue(changed, 'project_memory'), '新的记忆')
  assert.ok(!changed.includes('测试作品') && !changed.includes('保留人物的停顿'), 'Per-turn data must not leak between requests')

  const empty = await buildRootPrompt('main-agent', { currentProjectName: '', activeFilePath: '', creativeMemory: '' }, loader)
  for (const tag of ['project_name', 'active_file_path', 'project_memory']) assert.equal(contextValue(empty, tag), '')
  assert.doesNotMatch(empty, /^\s*\{\w+\}\s*$/m, 'Empty context must resolve every runtime slot')
  assert.equal(await buildRootPrompt(undefined, environment, loader), '')
  assert.equal(renderPrompt('{creativeMemory}', { creativeMemory: memory }), memory)
  assert.equal(renderPrompt('inline {missing}\n{value}', { value: '{missing}' }), 'inline {missing}\n{missing}')
  assert.throws(() => renderPrompt('{missing}', {}), /missing variable/)
  console.log('Verified prompt composition, escaped context tags, empty context and per-turn isolation. Wording and model behavior are not statically evaluated.')
}

verifyComposition().catch(error => { console.error(error); process.exitCode = 1 })
