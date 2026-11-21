const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { versionParts, compareVersions } = require('./release-version.cjs')
require('./register-typescript.cjs')
const { parseGithubRepository } = require('../src/shared/github-repository.ts')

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

function releaseFiles(directory, version, appId) {
  const names = fs.readdirSync(directory)
  if (names.some(name => !/^[\x20-\x7e]+$/.test(name))) throw new Error('Release filenames must be ASCII.')
  const installer = `Qings-${version}-Setup.exe`
  if (!names.includes(installer)) throw new Error('Expected versioned Qings installer is missing.')
  const feed = JSON.parse(fs.readFileSync(path.join(directory, 'releases.win.json'), 'utf8'))
  if (!Array.isArray(feed.Assets) || feed.Assets.length !== 1) throw new Error('Expected one complete Windows release package.')
  const asset = feed.Assets[0]
  if (asset.PackageId !== appId || asset.Version !== version || asset.Type !== 'Full'
    || !/^[a-z0-9_.-]+\.nupkg$/i.test(asset.FileName)) throw new Error('Release manifest identity/version is invalid.')
  const packageFile = path.join(directory, asset.FileName)
  const data = fs.readFileSync(packageFile)
  if (data.length !== asset.Size || crypto.createHash('sha256').update(data).digest('hex').toUpperCase() !== asset.SHA256.toUpperCase()) {
    throw new Error('Release package size or SHA256 is invalid.')
  }
  // Only these generated assets are published, never source, secrets or user data.
  return [installer, asset.FileName, 'releases.win.json', 'assets.win.json', 'README.txt'].map(name => {
    const file = path.join(directory, name)
    if (!fs.statSync(file).isFile()) throw new Error(`Missing release asset: ${name}`)
    return file
  })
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
  const files = releaseFiles(directory, configuration.version, builder.appId)
  if (process.argv.includes('--check')) { console.log('GitHub release configuration and assets verified.'); return }
  const target = process.env.GITHUB_SHA || spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
  if (!/^[a-f0-9]{40}$/i.test(target)) throw new Error('Cannot resolve the exact commit to release.')
  publishRelease(configuration, files, target, await latestPublishedVersion(configuration.repo))
}

module.exports = { releaseConfiguration, releaseFiles, latestPublishedVersion, publishRelease }
if (require.main === module) {
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
