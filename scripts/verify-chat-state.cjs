const assert = require('assert').strict
require('./register-typescript.cjs')
const { applyChunk, cloneMessagesForUpdate, createEmptySession, completeSessionTurn, finalizeInterruptedMessages, normalizeLoadedSession, prepareUserTurn } = require('../src/renderer/src/features/chat/chat-state.ts')

const prepared = prepareUserTurn({ session: createEmptySession(), text: '检查场景', images: [], context: '' }).session
assert.equal(prepared.messages[0].role, 'user')
assert.equal(prepared.title, '检查场景', 'A new conversation must immediately have a usable title')
const unicodeTitle = prepareUserTurn({ session: createEmptySession(), text: '😀'.repeat(25), images: [], context: '' }).session.title
assert.equal(Array.from(unicodeTitle).length, 20, 'Immediate titles must preserve whole Unicode characters')
assert.ok(!('agentConversation' in prepared), 'legacy conversation owner state survived')

const messages = prepared.messages
applyChunk(messages, { type: 'session_event', event: { type: 'tool_execution_start', toolCallId: 'read-1', toolName: 'read', args: { requests: [{ path: '/fiction/a.md' }] } } })
const cloned = cloneMessagesForUpdate(messages)
applyChunk(cloned, { type: 'session_event', event: { type: 'tool_execution_end', toolCallId: 'read-1', toolName: 'read', result: { content: [{ type: 'text', text: 'ok' }], details: undefined }, isError: false } })
assert.equal(cloned.find(message => message.role === 'tool').status, 'success')
assert.equal(messages.find(message => message.role === 'tool').status, 'running')
assert.equal(finalizeInterruptedMessages(messages).find(message => message.role === 'tool').status, 'error')
const completed = completeSessionTurn({ ...prepared, messages: cloned }, { requestId: 'r1', status: 'completed', usage: { usage: { input: 2, output: 3, cacheRead: 0, cacheWrite: 0, totalTokens: 5, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stages: [] } })
assert.equal(completed.usage.usage.totalTokens, 5)
assert.equal(completed.runStatus, 'completed')
assert.equal(completeSessionTurn(prepared, { requestId: 'r2', status: 'incomplete' }).runStatus, 'incomplete')
assert.equal(normalizeLoadedSession({ ...prepared, runStatus: 'running', runPhase: 'modifying' }).runStatus, 'interrupted')
console.log('Verified single-owner chat state, tool streaming, immutable updates, interruption recovery, and usage completion.')

const { turnReviewAnchors } = require('../src/renderer/src/features/chat/chat-state.ts')
const turns = [
  { id: 'u1', role: 'user', requestId: 'r1' },
  { id: 't1', role: 'tool' },
  { id: 'a1', role: 'assistant', content: 'long reply'.repeat(1000) },
  { id: 'u2', role: 'user', requestId: 'r2' },
  { id: 'error', role: 'error' },
  { id: 'old', role: 'user' },
  { id: 'a-old', role: 'assistant' },
  { id: 'u3', role: 'user', requestId: 'r3' },
  { id: 'stopped-tool', role: 'tool' },
]
assert.deepEqual([...turnReviewAnchors(turns)], [['a1', 'r1'], ['error', 'r2'], ['stopped-tool', 'r3']])
assert.deepEqual([...turnReviewAnchors(turns.slice(0, 1))], [['u1', 'r1']])
console.log('Verified Diff review follows each turn tail, including long replies, failures and stopped tools; unlinked history stays unlinked.')
