import { utilityProcess } from 'electron'
import { EventEmitter } from 'node:events'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import type { SubagentInit, SubagentRequest, SubagentReply } from '../llm/subagents/protocol'

export function launchPiSubagent(args: string[], cwd: string, init: SubagentInit, onRequest: (request: SubagentRequest, reply: (response: SubagentReply) => void) => void, onExit: () => Promise<void>) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-pi-child-'))
  fs.writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({ retry: { enabled: false } }))
  const env: Record<string, string> = { PI_CODING_AGENT_DIR: directory, PI_SKIP_VERSION_CHECK: '1' }
  for (const name of ['SystemRoot', 'WINDIR', 'PATH', 'TEMP', 'TMP', 'USERPROFILE', 'HOME']) if (process.env[name]) env[name] = process.env[name]!
  const proc = utilityProcess.fork(path.join(__dirname, 'pi-subagent-worker.mjs'), [
    '--offline', '--no-extensions', '--no-skills', '--no-prompt-templates', '--no-context-files', '--no-tools',
    '-e', path.join(__dirname, 'pi-subagent-extension.mjs'), ...args,
  ], { cwd, env, stdio: 'pipe', serviceName: 'Qings Pi subagent' })
  const events = new EventEmitter()
  let exited = false
  proc.on('spawn', () => proc.postMessage(init))
  proc.on('message', (request: SubagentRequest) => onRequest(request, response => { if (!exited) proc.postMessage(response) }))
  proc.on('exit', code => {
    exited = true
    // Drain actual domain writes and model usage before the official dispatcher completes.
    void onExit().catch(() => {}).finally(() => {
      fs.rmSync(directory, { recursive: true, force: true })
      events.emit('close', code)
    })
  })
  return Object.defineProperty(Object.assign(events, { stdout: proc.stdout!, stderr: proc.stderr!, kill: (_signal?: string) => proc.kill() }), 'killed', { get: () => exited }) as EventEmitter & { stdout: NodeJS.ReadableStream; stderr: NodeJS.ReadableStream; kill(signal?: string): boolean; killed: boolean }
}
