const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { versionParts, compareVersions } = require('./release-version.cjs')
require('./register-typescript.cjs')
const { parseGithubRepository } = require('../src/shared/github-repository.ts')
const { deltaPackageName } = require('../src/shared/app-update.ts')

function releaseConfiguration(pkg, environment = process.env) {
  const repo = parseGithubRepository(pkg.repository.url)
  if (!repo) throw new Error('Fill package.json.repository.url with the public GitHub repository before publishing.')
  const version = pkg.appVersion
  versionParts(version)
  const tag = `v${version}`
  if (environment.GITHUB_REPOSITORY && environment.GITHUB_REPOSITORY.toLowerCase() !== repo.slug.toLowerCase()) {
    throw new Error('Configured repository differs from the repository running this workflow.')
  }
  if (environment.GITHUB_REF_TYPE === 'tag' && environment.GITHUB_REF_NAME !== tag) throw new Error('Git tag must match package.json appVersion.')
  return { repo, tag, version }
}

function fullPackage(feed, version, appId) {
  const full = feed.Assets.find(asset => asset.Type === 'Full')
  if (!full || full.PackageId !== appId || full.Version !== version || full.FileName !== `${appId}-${version}-full.nupkg`) {
    throw new Error('Release manifest identity/version is invalid.')
  }
  return full
}

function verifyPackage(asset, data) {
  if (!data.length || data.length !== asset.Size || crypto.hash('sha256', data).toUpperCase() !== asset.SHA256.toUpperCase()) {
    throw new Error('Release package size or SHA256 is invalid.')
  }
}

function releaseFiles(directory, version, appId) {
  const names = fs.readdirSync(directory)
  if (names.some(name => !/^[\x20-\x7e]+$/.test(name))) throw new Error('Release filenames must be ASCII.')
  const installer = `Qings-${version}-Setup.exe`
  if (!names.includes(installer)) throw new Error('Expected versioned Qings installer is missing.')
  const feed = JSON.parse(fs.readFileSync(path.join(directory, 'releases.win.json'), 'utf8'))
  const full = fullPackage(feed, version, appId)
  const delta = feed.Assets.find(asset => asset.Type === 'Delta')
  if (feed.Assets.length !== (delta ? 2 : 1)) throw new Error('Expected one full package and at most one delta.')
  if (delta) {
    const base = /-from-(\d+\.\d+\.\d+)-delta\.nupkg$/.exec(delta.FileName)?.[1]
    if (!base || compareVersions(base, version) >= 0 || delta.PackageId !== appId || delta.Version !== version
      || delta.FileName !== deltaPackageName(appId, version, base) || delta.Size >= full.Size) {
      throw new Error('Invalid delta identity, base version or size.')
    }
  }
  for (const asset of feed.Assets) verifyPackage(asset, fs.readFileSync(path.join(directory, asset.FileName)))
  // Only these generated assets are published, never source, secrets or user data.
  return [installer, ...feed.Assets.map(asset => asset.FileName), 'releases.win.json', 'assets.win.json', 'README.txt'].map(name => {
    const file = path.join(directory, name)
    if (!fs.statSync(file).isFile()) throw new Error(`Missing release asset: ${name}`)
    return file
  })
}

async function prepareDelta({ repo, version }, directory, appId, request = fetch) {
  const base = await latestPublishedVersion(repo, request)
  if (!base || compareVersions(base, version) >= 0) return
  const url = `${repo.url}/releases/download/v${base}/`
  const manifest = await request(url + 'releases.win.json', { signal: AbortSignal.timeout(30000) })
  if (!manifest.ok) throw new Error(`Cannot fetch delta base manifest (HTTP ${manifest.status}).`)
  const previous = fullPackage(await manifest.json(), base, appId)
  const response = await request(url + previous.FileName, { signal: AbortSignal.timeout(600000) })
  if (!response.ok) throw new Error(`Cannot fetch delta base package (HTTP ${response.status}).`)
  const bytes = Buffer.from(await response.arrayBuffer())
  verifyPackage(previous, bytes)
  const full = fullPackage(JSON.parse(fs.readFileSync(path.join(directory, 'releases.win.json'), 'utf8')), version, appId)
  const temp = fs.mkdtempSync(path.join(path.dirname(directory), 'delta-base-'))
  const baseFile = path.join(temp, previous.FileName)
  try {
    fs.writeFileSync(baseFile, bytes)
    require('./package-windows.cjs').addDeltaPackage(directory, full, base, baseFile)
  } finally {
    fs.rmSync(baseFile, { force: true })
    fs.rmdirSync(temp)
  }
}

function gh(args) {
  const result = spawnSync('gh', args, { stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`GitHub release command failed (${result.status}); an incomplete draft is left unpublished.`)
}

async function latestPublishedVersion(repo, request = fetch) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
  if (process.env.GH_TOKEN) headers.Authorization = `Bearer ${process.env.GH_TOKEN}`
  const response = await request(`https://api.github.com/repos/${repo.slug}/releases/latest`, {
    headers, cache: 'no-store', signal: AbortSignal.timeout(15000),
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Cannot check the latest GitHub release (HTTP ${response.status}).`)
  const { tag_name: tag } = await response.json()
  if (typeof tag !== 'string' || !tag.startsWith('v')) throw new Error('Latest release must have a v-prefixed version tag.')
  const version = tag.slice(1)
  versionParts(version)
  return version
}

function publishRelease(configuration, files, target, latestVersion, run = gh) {
  const { repo, tag, version } = configuration
  const destination = ['--repo', repo.slug]
  const latestFlag = latestVersion === null || compareVersions(version, latestVersion) > 0 ? '--latest' : '--latest=false'
  // A failure at any upload leaves a draft, so clients cannot see partial files.
  run(['release', 'create', tag, ...destination, '--draft', '--target', target, '--title', `Qings ${version}`,
    '--notes', `Qings ${version}\n\nWindows x64 installer and verified update package.`])
  run(['release', 'upload', tag, ...destination, ...files])
  run(['release', 'edit', tag, ...destination, '--draft=false', '--prerelease=false', latestFlag])
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const pkg = require('../package.json')
  const configuration = releaseConfiguration(pkg)
  if (process.argv.includes('--preflight')) { console.log(`Ready to build ${configuration.repo.slug} ${configuration.tag}`); return }
  const builder = require('yaml').parse(fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8'))
  const directory = path.join(root, builder.directories.output, 'releases', configuration.version)
  if (process.argv.includes('--prepare-delta')) {
    await prepareDelta(configuration, directory, builder.appId)
    return
  }
  const files = releaseFiles(directory, configuration.version, builder.appId)
  if (process.argv.includes('--check')) { console.log('GitHub release configuration and assets verified.'); return }
  const target = process.env.GITHUB_SHA || spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
  if (!/^[a-f0-9]{40}$/i.test(target)) throw new Error('Cannot resolve the exact commit to release.')
  publishRelease(configuration, files, target, await latestPublishedVersion(configuration.repo))
}

module.exports = { releaseConfiguration, releaseFiles, latestPublishedVersion, prepareDelta, publishRelease }
if (require.main === module) {
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
