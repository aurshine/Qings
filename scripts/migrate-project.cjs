const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { isDeepStrictEqual } = require('node:util')
const { parseDocument } = require('yaml')

// Load the same path guards, validators and atomic writer as the application.
function projectIO() {
  const { outputFiles } = require('esbuild').buildSync({
    stdin: { resolveDir: __dirname, loader: 'ts', contents: `
      export { llmConfigPath, piConfigPath, parseLLMDocument } from '../src/main/project/llm-config-store'
      export { parseMemoryWork } from '../src/main/project/memory-work-store'
      export { writeTextFileAtomicSync } from '../src/main/desktop/atomic-write'
      export { DEFAULT_MEMORY_SCHEDULE } from '../src/shared/ai-settings'
    ` },
    bundle: true, platform: 'node', packages: 'external', format: 'cjs', write: false,
  })
  const runtime = new Module(__filename, module)
  runtime.paths = module.paths
  runtime._compile(outputFiles[0].text, __filename)
  return runtime.exports
}

function migrateSettings(source, io, changes) {
  const doc = parseDocument(source)
  if (doc.errors.length || doc.warnings.length) throw new Error()
  const expected = doc.toJS({ maxAliasCount: 0 })
  const settings = expected.settings
  if (settings && Object.hasOwn(settings, 'defaultThinkingLevel')) {
    delete settings.defaultThinkingLevel
    doc.deleteIn(['settings', 'defaultThinkingLevel'])
    changes.push('移除已停用的默认思考档位，保留各模型档位')
  }
  const schedule = settings?.memorySchedule
  if (schedule) {
    const prefix = ['settings', 'memorySchedule']
    if (schedule.frequency === 'custom') {
      schedule.frequency = io.DEFAULT_MEMORY_SCHEDULE.frequency
      doc.setIn([...prefix, 'frequency'], schedule.frequency)
      changes.push('自定义学习频率改为标准档')
    }
    for (const key of ['custom', 'onSessionChange']) {
      if (!Object.hasOwn(schedule, key)) continue
      delete schedule[key]
      doc.deleteIn([...prefix, key])
      changes.push(key === 'custom' ? '移除自定义阈值' : '移除跨会话开关，启用学习后切换会话将触发学习')
    }
  }
  const result = changes.length ? doc.toString({ lineWidth: 0 }) : source
  if (!isDeepStrictEqual(io.parseLLMDocument(result), expected)) throw new Error()
  return result
}

function migrateWork(source, io, changes) {
  const work = JSON.parse(source)
  if (Object.hasOwn(work, 'stats')) {
    delete work.stats
    changes.push('移除学习统计，保留待处理轮次和暂存笔记')
  }
  const result = changes.length ? JSON.stringify(work) : source
  io.parseMemoryWork(result)
  return result
}

function migrateProject(directory, apply = false) {
  const root = fs.realpathSync(directory)
  const io = projectIO()
  const plan = []
  function inspect(file, maxBytes, transform) {
    if (!fs.existsSync(file)) return
    const name = path.relative(root, file)
    const changes = []
    if (fs.statSync(file).size > maxBytes) throw new Error(name + ' 超出大小限制')
    const original = fs.readFileSync(file)
    let result
    try {
      result = transform(new TextDecoder('utf-8', { fatal: true }).decode(original), io, changes)
    } catch {
      // Parser errors can contain API keys, tokens or conversation excerpts.
      throw new Error(name + ' 格式无效或无法无损转换，请检查原文件')
    }
    if (Buffer.byteLength(result) > maxBytes) throw new Error(name + ' 转换后超出大小限制')
    if (changes.length) plan.push({ file, name, original, result, changes })
  }
  inspect(io.llmConfigPath(root), 1024 * 1024, migrateSettings)
  inspect(io.piConfigPath(root, 'memory-work.json'), 2 * 1024 * 1024, migrateWork)
  if (!plan.length) return console.log('未发现需要转换的 0.0.54 配置或记忆工作记录。')
  for (const item of plan) console.log(item.name, item.changes.join('，'))
  if (!apply) return console.log('仅预览，未写入。关闭 Qings 后加 --apply 执行。')

  const backup = fs.mkdtempSync(path.join(root, '.qings-backup-'))
  console.log('备份目录可能含明文凭据，请妥善保管', backup)
  for (const { name, original } of plan) {
    const target = path.join(backup, name)
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
    fs.writeFileSync(target, original, { flag: 'wx', mode: 0o600 })
  }
  for (const { file, original, result, name } of plan) {
    if (!original.equals(fs.readFileSync(file))) throw new Error(name + ' 已被其他程序修改，停止迁移')
    io.writeTextFileAtomicSync(file, result)
    console.log('已转换', name)
  }
}

const [directory, option, ...extra] = process.argv.slice(2)
if (!directory || directory.startsWith('--') || (option !== undefined && option !== '--apply') || extra.length) {
  console.log('用法 npm run migrate:project -- "作品根目录" [--apply]')
  if (directory !== '--help') process.exitCode = 1
} else {
  try { migrateProject(directory, option === '--apply') }
  catch (error) { console.error('迁移未完成，' + error.message); process.exitCode = 1 }
}
