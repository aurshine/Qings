const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const commands = require('../package.json').scripts
const docsRoot = path.join(root, 'docs')
const currentDocs = fs.existsSync(docsRoot)
  ? fs.readdirSync(docsRoot, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.md')).map(entry => `docs/${entry.name}`)
  : []
const files = ['AGENTS.md', ...currentDocs]
const failures = []

// Fenced examples can contain illustrative commands and paths.
function prose(source) {
  return source.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\s*$/gm, '')
}

for (const file of files) {
  const source = prose(fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n'))
  for (const match of source.matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)) {
    const target = match[1].split('#')[0]
    if (!target || /^(?:[a-z]+:|\/)/i.test(target) || /[<>{}]/.test(target)) continue
    const destination = path.resolve(path.dirname(path.join(root, file)), decodeURIComponent(target))
    const relative = path.relative(root, destination)
    if (relative === 'development' || relative.startsWith('development' + path.sep)) {
      failures.push(`${file}: current documentation links to local development material ${target}`)
      continue
    }
    // Checkouts without the design documents still validate the development index.
    if (!currentDocs.length && relative.startsWith('docs' + path.sep)) continue
    if (!fs.existsSync(destination)) failures.push(`${file}: missing link target ${target}`)
  }
  for (const match of source.matchAll(/\b(?:npm run ([a-z][a-z0-9:-]*)|verify:[a-z][a-z0-9-]*|export:system-prompt|evaluate:memory)\b/g)) {
    const command = match[1] ?? match[0]
    if (!Object.hasOwn(commands, command)) failures.push(`${file}: unknown package command ${command}`)
  }
  for (const match of source.matchAll(/`((?:src|scripts|resources|prompts|build|\.github|\.config)\/[^\s`]+|electron\.vite\.config\.ts|electron-builder\.yml)`/g)) {
    const entry = match[1]
    if (/[*?<>…]|(?:^|\/)\.\.\.(?:\/|$)/.test(entry)) continue
    if (!fs.existsSync(path.join(root, entry))) failures.push(`${file}: missing implementation entry ${entry}`)
  }
}

if (fs.existsSync(path.join(root, '.git'))) {
  const options = { cwd: root, encoding: 'utf8' }
  const git = args => execFileSync('git', args, options).trim()
  const paths = [...new Set(['docs/project-structure.md', ...currentDocs])]
  const ignored = spawnSync('git', ['check-ignore', '--no-index', '--', ...paths], options)
  if (ignored.error) throw ignored.error
  assert.equal(ignored.status, 1, `Design documents must be eligible for Git. ${ignored.stdout || ignored.stderr}`)
  assert.equal(git(['check-ignore', '--no-index', '--', 'development/']), 'development/', 'Development records must stay ignored')
  assert.equal(git(['ls-files', '--', 'development', 'CODE_AUDIT.md']), '', 'Development records and the audit report must remain untracked')
}

assert.deepEqual(failures, [], 'Local project documentation is out of sync')
console.log(`Verified the development index, ${currentDocs.length} current design documents, and Git policy for docs, development records and the audit report.`)
