import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FuseState, FuseV1Options, FuseVersion, getCurrentFuseWire } from '@electron/fuses'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const executablePath = path.resolve(scriptDirectory, '..', 'dist', 'win-unpacked', 'Qings.exe')
const wire = await getCurrentFuseWire(executablePath)

const expected = new Map([
  [FuseV1Options.RunAsNode, FuseState.DISABLE],
  [FuseV1Options.EnableCookieEncryption, FuseState.ENABLE],
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable, FuseState.DISABLE],
  [FuseV1Options.EnableNodeCliInspectArguments, FuseState.DISABLE],
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation, FuseState.ENABLE],
  [FuseV1Options.OnlyLoadAppFromAsar, FuseState.ENABLE],
  [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot, FuseState.DISABLE],
  [FuseV1Options.GrantFileProtocolExtraPrivileges, FuseState.DISABLE],
  [FuseV1Options.WasmTrapHandlers, FuseState.ENABLE],
])

if (wire.version !== FuseVersion.V1) {
  throw new Error(`Unsupported Electron fuse wire version: ${wire.version}`)
}

for (const [option, expectedState] of expected) {
  const actualState = wire[option]
  if (actualState !== expectedState) {
    throw new Error(`${FuseV1Options[option]} expected ${FuseState[expectedState]}, got ${FuseState[actualState] ?? actualState}`)
  }
}

const numericFuseKeys = Object.keys(wire).filter(key => /^\d+$/.test(key))
if (numericFuseKeys.length !== expected.size) {
  throw new Error(`Electron fuse wire contains ${numericFuseKeys.length} entries, but ${expected.size} are explicitly verified`)
}

console.log(`Verified ${expected.size} packaged Electron fuse states in ${executablePath}.`)
