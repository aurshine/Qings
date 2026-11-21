// Electron's official Node utility process hosts the unmodified Pi CLI.
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { installPiToolResultBoundary } from '../llm/runtime/pi-tool-result-boundary'
const port = (process as typeof process & { parentPort: { once(event: string, callback: (event: { data: unknown }) => void): void } }).parentPort
port.once('message', async event => {
  ;(globalThis as Record<string, unknown>).__qingSubagentInit = event.data
  const entry = import.meta.resolve('@earendil-works/pi-coding-agent')
  // Resolve from the CLI package: npm may install its Agent in a nested node_modules.
  const agentPackage = createRequire(entry).resolve('@earendil-works/pi-agent-core/package.json')
  const { Agent } = await import(new URL('./dist/index.js', pathToFileURL(agentPackage)).href)
  installPiToolResultBoundary(Agent.prototype, process.cwd())
  const cli = await import(new URL('./main.js', entry).href)
  await cli.main(process.argv.slice(2))
  for (const output of [process.stdout, process.stderr]) if (output.writableLength > 0) await new Promise<void>(resolve => output.once('drain', resolve))
  process.exit(process.exitCode ?? 0)
})
