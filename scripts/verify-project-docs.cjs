const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const commands = require('../package.json').scripts
const currentDocs = markdownFiles('docs')
const agentGuides = markdownFiles('agent-guides')
const files = ['README.md', 'AGENTS.md', ...currentDocs, ...agentGuides]
const localDocDirectories = ['development', 'local-docs']
const failures = []
const proseByPath = new Map()
const anchorsByPath = new Map()

function markdownFiles(directory) {
  return fs.readdirSync(path.join(root, directory), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
    .map(entry => `${directory}/${entry.name}`)
}

// Fenced examples can contain illustrative commands and paths.
function readProse(file) {
  if (!proseByPath.has(file)) {
    const source = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
    proseByPath.set(file, source.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\s*$/gm, ''))
  }
  return proseByPath.get(file)
}

// Repository Markdown uses ATX headings and GitHub-style heading anchors.
function headingAnchors(file) {
  if (!anchorsByPath.has(file)) {
    const anchors = new Set()
    for (const [, heading] of readProse(file).matchAll(/^ {0,3}#{1,6}[ \t]+(.+)$/gm)) {
      const base = heading.replace(/[ \t]+#+[ \t]*$/, '').trim().toLowerCase()
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '').replace(/ /g, '-')
      let anchor = base
      for (let suffix = 1; anchors.has(anchor); suffix++) anchor = `${base}-${suffix}`
      anchors.add(anchor)
    }
    anchorsByPath.set(file, anchors)
  }
  return anchorsByPath.get(file)
}

for (const file of files) {
  const absoluteFile = path.join(root, file)
  const source = readProse(absoluteFile)
  for (const match of source.matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)) {
    const link = match[1]
    if (/^(?:[a-z]+:|\/)/i.test(link) || /[<>{}]/.test(link)) continue
    const [target, fragment] = link.split('#', 2)
    const destination = target ? path.resolve(path.dirname(absoluteFile), decodeURIComponent(target)) : absoluteFile
    const relative = path.relative(root, destination)
    if (localDocDirectories.includes(relative.split(path.sep)[0])) {
      failures.push(`${file}: repository documentation links to local material ${target}`)
      continue
    }
    if (!fs.existsSync(destination)) {
      failures.push(`${file}: missing link target ${target}`)
      continue
    }
    if (fragment && path.extname(destination) === '.md' && !headingAnchors(destination).has(decodeURIComponent(fragment))) {
      failures.push(`${file}: missing heading anchor ${link}`)
    }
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
  const paths = [...currentDocs, ...agentGuides]
  const ignored = spawnSync('git', ['check-ignore', '--no-index', '--', ...paths], options)
  if (ignored.error) throw ignored.error
  assert.equal(ignored.status, 1, `Project documentation must be eligible for Git. ${ignored.stdout || ignored.stderr}`)
  for (const directory of localDocDirectories) {
    const probe = `${directory}/example.md`
    assert.equal(git(['check-ignore', '--no-index', '--', probe]), probe, `${directory}/ must stay ignored`)
  }
  assert.equal(git(['ls-files', '--', ...localDocDirectories, 'CODE_AUDIT.md']), '', 'Local documents and the audit report must remain untracked')
}

assert.deepEqual(failures, [], 'Local project documentation is out of sync')
console.log(`Verified ${files.length} project documents and Git policy for versioned and local documentation.`)
