const { execFileSync } = require('node:child_process')
const pkg = require('../package.json')

function versionParts(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error('Release version must be x.y.z.')
  }
  return version.split('.').map(part => BigInt(part))
}

function compareVersions(version, otherVersion) {
  const parts = versionParts(version)
  const otherParts = versionParts(otherVersion)
  const difference = parts.findIndex((part, index) => part !== otherParts[index])
  if (difference === -1) return 0
  return parts[difference] > otherParts[difference] ? 1 : -1
}

function readPackageVersion(commit) {
  return JSON.parse(execFileSync('git', ['show', `${commit}:package.json`], { encoding: 'utf8' })).appVersion
}

function shouldPublishVersion(version, before, readVersion = readPackageVersion) {
  if (!/^[a-f0-9]{40}$/i.test(before)) throw new Error('Cannot resolve the commit before this push.')
  if (before === '0'.repeat(40)) {
    versionParts(version)
    return true
  }
  const previousVersion = readVersion(before)
  const change = compareVersions(version, previousVersion)
  if (change < 0) throw new Error(`Release version decreased from ${previousVersion} to ${version}.`)
  return change > 0
}

module.exports = { versionParts, compareVersions, shouldPublishVersion }

if (require.main === module) {
  try {
    console.log(shouldPublishVersion(pkg.appVersion, process.env.BEFORE_COMMIT))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
