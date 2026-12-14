const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const yaml = require('yaml')
const { releaseConfiguration, releaseFiles, latestPublishedVersion, prepareDelta, publishRelease } = require('./github-release.cjs')
const { shouldPublishVersion } = require('./release-version.cjs')
const { parseGithubRepository } = require('../src/shared/github-repository.ts')

const pkg = require('../package.json')
const before = 'a'.repeat(40)
assert.equal(shouldPublishVersion('0.0.1', '0'.repeat(40), () => assert.fail('A new branch has no previous commit')), true)
assert.equal(shouldPublishVersion('0.0.2', before, commit => {
  assert.equal(commit, before)
  return '0.0.1'
}), true)
assert.equal(shouldPublishVersion('0.0.2', before, () => '0.0.2'), false)
assert.throws(() => shouldPublishVersion('0.0.2', before, () => '0.0.10'), /decreased/)
assert.throws(() => shouldPublishVersion('0.0.2', 'master'), /Cannot resolve/)
assert.equal(parseGithubRepository('https://github.com/OWNER/REPOSITORY'), null)
assert.equal(parseGithubRepository('https://github.com/example/qings.git').url, 'https://github.com/example/qings')
for (const url of ['http://github.com/example/qings', 'https://evil.example/example/qings',
  'https://github.com/example/qings/releases', 'https://token@github.com/example/qings', 'https://github.com/example/qings?token=secret']) {
  assert.throws(() => parseGithubRepository(url))
}
assert.throws(() => releaseConfiguration({ ...pkg, repository: { url: 'https://github.com/OWNER/REPOSITORY' } }, {}), /Fill/)
const configured = { ...pkg, repository: { url: 'https://github.com/example/qings' } }
assert.throws(() => releaseConfiguration(configured, { GITHUB_REPOSITORY: 'other/repo' }), /differs/)
assert.throws(() => releaseConfiguration(configured, { GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: `v${pkg.appVersion}-mismatch` }), /tag/)
const configuration = releaseConfiguration(configured, { GITHUB_REPOSITORY: 'example/qings', GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: `v${pkg.appVersion}` })
fs.mkdirSync('out/verification', { recursive: true })
const directory = fs.mkdtempSync(path.resolve('out/verification/github-release-'))
const file = `com.qings.app-${pkg.appVersion}-full.nupkg`
const bytes = Buffer.from('deterministic package fixture')
fs.writeFileSync(path.join(directory, file), bytes)
for (const name of [`Qings-${pkg.appVersion}-Setup.exe`, 'README.txt', 'assets.win.json']) fs.writeFileSync(path.join(directory, name), 'fixture')
const feed = { Assets: [{ PackageId: 'com.qings.app', Version: pkg.appVersion, Type: 'Full', FileName: file,
  Size: bytes.length, SHA256: crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase() }] }
fs.writeFileSync(path.join(directory, 'releases.win.json'), JSON.stringify(feed))
const files = releaseFiles(directory, pkg.appVersion, 'com.qings.app')
assert.equal(files.length, 5)
const commands = []
publishRelease(configuration, files, before, null, args => commands.push(args))
assert(commands[0].includes('--draft'))
assert.equal(commands[1][1], 'upload')
assert(commands[2].includes('--draft=false'))
assert(commands[2].includes('--latest'))
assert(commands.every(args => args.includes('example/qings')))
const delayedCommands = []
publishRelease(configuration, files, before, '0.1.0', args => delayedCommands.push(args))
assert(delayedCommands[2].includes('--latest=false'), 'A delayed older build must keep the current Latest release')
const failedCommands = []
assert.throws(() => publishRelease(configuration, files, before, null, args => {
  failedCommands.push(args)
  if (args[1] === 'upload') throw new Error('upload failed')
}), /upload failed/)
assert.equal(failedCommands.length, 2, 'Failed uploads must never publish a partial release')
const deltaBytes = Buffer.from('patch')
const delta = { ...feed.Assets[0], Type: 'Delta', FileName: `com.qings.app-${pkg.appVersion}-from-0.0.1-delta.nupkg`,
  Size: deltaBytes.length, SHA256: crypto.hash('sha256', deltaBytes) }
const writeFeed = (...extras) => fs.writeFileSync(path.join(directory, 'releases.win.json'), JSON.stringify({ Assets: [...feed.Assets, ...extras] }))
fs.writeFileSync(path.join(directory, delta.FileName), deltaBytes)
writeFeed(delta)
assert.deepEqual(releaseFiles(directory, pkg.appVersion, 'com.qings.app').map(value => path.basename(value)),
  [`Qings-${pkg.appVersion}-Setup.exe`, file, delta.FileName, 'releases.win.json', 'assets.win.json', 'README.txt'])
writeFeed(delta, delta)
assert.throws(() => releaseFiles(directory, pkg.appVersion, 'com.qings.app'), /one delta/)
for (const invalid of [{ FileName: '../outside.nupkg' }, { Version: '1.0.0' }, { PackageId: 'wrong.id' },
  { FileName: `com.qings.app-${pkg.appVersion}-from-${pkg.appVersion}-delta.nupkg` }, { Size: bytes.length }]) {
  writeFeed({ ...delta, ...invalid })
  assert.throws(() => releaseFiles(directory, pkg.appVersion, 'com.qings.app'), /Invalid delta/)
}
writeFeed({ ...delta, SHA256: '0'.repeat(64) })
assert.throws(() => releaseFiles(directory, pkg.appVersion, 'com.qings.app'), /SHA256/)
writeFeed()
fs.writeFileSync(path.join(directory, file), 'corruption')
assert.throws(() => releaseFiles(directory, pkg.appVersion, 'com.qings.app'), /SHA256/)
const workflow = yaml.parse(fs.readFileSync('.github/workflows/release.yml', 'utf8'))
assert.deepEqual(workflow.on.push.branches, ['master'])
assert.equal(workflow.concurrency.queue, 'max')
assert.equal(workflow.jobs.version.steps[0].with['fetch-depth'], 0)
assert.equal(workflow.jobs.version.steps.at(-1).env.BEFORE_COMMIT, '${{ github.event.before }}')
assert.equal(workflow.jobs.release.needs, 'version')
assert.equal(workflow.jobs.release.if, "needs.version.outputs.publish == 'true'")
assert.equal(workflow.jobs.release.permissions.contents, 'write')
assert.equal(workflow.permissions.contents, 'read')
assert(workflow.jobs.release.steps.some(step => step.run === 'npm run dist:win'))
const steps = workflow.jobs.release.steps.map(step => step.run)
const prepare = steps.indexOf('node scripts/github-release.cjs --prepare-delta')
assert(prepare > steps.indexOf('npm run dist:win') && prepare < steps.indexOf('node scripts/github-release.cjs --check'))
assert.equal(workflow.jobs.release.steps.at(-1).run, 'npm run release:github')
assert.equal(workflow.jobs.release.steps.at(-1).env.GH_TOKEN, '${{ github.token }}')

async function verifyLatestLookup() {
  const expectedUrl = 'https://api.github.com/repos/example/qings/releases/latest'
  assert.equal(await latestPublishedVersion(configuration.repo, async url => {
    assert.equal(url, expectedUrl)
    return new Response(null, { status: 404 })
  }), null)
  assert.equal(await latestPublishedVersion(configuration.repo, async () => Response.json({ tag_name: 'v0.0.10' })), '0.0.10')
  await assert.rejects(latestPublishedVersion(configuration.repo, async () => new Response(null, { status: 403 })), /HTTP 403/)
  for (const response of [new Response(null, { status: 404 }), Response.json({ tag_name: 'v' + pkg.appVersion })]) {
    await prepareDelta(configuration, directory, 'com.qings.app', async url => {
      assert.equal(url, expectedUrl)
      return response
    })
  }
  await assert.rejects(prepareDelta(configuration, directory, 'com.qings.app', async url => {
    if (url === expectedUrl) return Response.json({ tag_name: 'v0.0.1' })
    if (url.endsWith('releases.win.json')) return Response.json({ Assets: [{ ...feed.Assets[0], Version: '0.0.1', FileName: 'com.qings.app-0.0.1-full.nupkg' }] })
    assert.equal(url, 'https://github.com/example/qings/releases/download/v0.0.1/com.qings.app-0.0.1-full.nupkg')
    return new Response('tampered')
  }), /SHA256/)
  console.log('Verified push-version detection, GitHub release selection, repository guards, asset hashes and draft/upload/publish ordering.')
}

verifyLatestLookup().catch(error => { console.error(error); process.exitCode = 1 })
