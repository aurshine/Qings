const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { buildSync } = require('esbuild')

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-api-keys-'))
const projectA = path.join(directory, 'project-a')
const projectB = path.join(directory, 'project-b')
fs.mkdirSync(projectA)
fs.mkdirSync(projectB)
const output = buildSync({
  entryPoints: ['src/main/desktop/secretStore.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  // This check exercises explicit project credentials, not desktop startup.
  external: ['electron', './project-context'],
  write: false,
}).outputFiles[0].text
const electron = {
  app: { getPath: () => directory },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from(value, 'utf8'),
    decryptString: buffer => buffer.toString('utf8'),
  },
}
const bundled = { exports: {} }
new Function('require', 'module', 'exports', '__filename', '__dirname', output)(
  name => name === 'electron' ? electron : name === './project-context'
    ? { getCurrentProjectPath: () => { throw new Error('API key checks must bind an explicit project') } }
    : require(name),
  bundled,
  bundled.exports,
  path.join(directory, 'secret-store-test.cjs'),
  directory,
)
const { setApiKey, getApiKey, hasApiKey, deleteApiKey, readChatGPTSecret, writeChatGPTSecret, getChatGPTHostId } = bundled.exports
const setKey = (endpoint, key) => setApiKey(endpoint, key, projectA, 'https://example.test/v1')
const getKey = endpoint => getApiKey(endpoint, projectA)
const hasKey = endpoint => hasApiKey(endpoint, projectA)
const deleteKey = endpoint => deleteApiKey(endpoint, projectA)

try {
  const hostId = getChatGPTHostId()
  assert.match(hostId, /^urn:uuid:/)
  assert.equal(getChatGPTHostId(), hostId, 'Installation identity must survive repeated access')
  const oauth = { activeAccountId: 'account-a', accounts: [{ id: 'account-a', label: '账号 A', clientId: 'client-a', tokens: { access: 'oauth-secret', refresh: 'oauth-refresh', expires: Date.now() + 3600000, scopes: ['chatgpt.tokens.use.direct'] } }] }
  writeChatGPTSecret(projectA, oauth)
  assert.deepEqual(readChatGPTSecret(projectA), oauth)
  assert.equal(readChatGPTSecret(projectB), undefined)
  assert.equal(getKey('chatgpt').key, '', 'API-key IPC must never expose OAuth records')
  electron.safeStorage.isEncryptionAvailable = () => { throw new Error('Credentials must not use OS encryption') }
  assert.deepEqual(readChatGPTSecret(projectA), oauth)
  process.env.QINGS_VERIFY_API_KEY = 'resolved-secret'
  assert.equal(setKey('provider-a', '$QINGS_VERIFY_API_KEY').ok, true)
  assert.deepEqual(getKey('provider-a'), { key: 'resolved-secret', encrypted: false })
  assert.equal(hasKey('provider-a'), true)
  assert.equal(hasApiKey('provider-a', projectB), false, 'Projects must not share credentials')
  const secretFile = path.join(projectA, '.Qings', '.llm.yaml')
  assert.equal(fs.existsSync(path.join(directory, 'project-secrets')), false)
  assert.equal(fs.existsSync(path.join(directory, 'chatgpt-secrets')), false)
  assert.deepEqual(readChatGPTSecret(projectA), oauth, 'API-key saves must preserve OAuth credentials')
  assert.equal(fs.readFileSync(secretFile, 'utf8').includes('$QINGS_VERIFY_API_KEY'), false)

  process.env.QINGS_VERIFY_API_KEY = 'changed-secret'
  assert.equal(getKey('provider-a').key, 'resolved-secret')
  assert.equal(setKey('provider-b', 'literal-secret').ok, true)
  assert.equal(getKey('provider-b').key, 'literal-secret')

  const intactKeyring = fs.readFileSync(secretFile)
  fs.writeFileSync(secretFile, 'llm: [broken-secret: [')
  assert.throws(() => getKey('provider-a'), error => !error.message.includes('broken-secret'))
  assert.equal(setKey('provider-c', 'new-secret').ok, false)
  assert.equal(deleteKey('provider-b'), false)
  assert.equal(fs.readFileSync(secretFile, 'utf8'), 'llm: [broken-secret: [')
  fs.writeFileSync(secretFile, intactKeyring)
  assert.equal(getKey('provider-b').key, 'literal-secret')

  delete process.env.QINGS_VERIFY_API_KEY
  const missing = setKey('provider-a', '$QINGS_VERIFY_API_KEY')
  assert.equal(missing.ok, false)
  assert.match(missing.error, /环境变量/)
  assert.equal(getKey('provider-a').key, 'resolved-secret')
  process.env.QINGS_VERIFY_API_KEY = '  '
  assert.equal(setKey('provider-a', '$QINGS_VERIFY_API_KEY').ok, false)
  assert.equal(getKey('provider-a').key, 'resolved-secret')
  assert.equal(setKey('provider-a', '$INVALID-NAME').ok, false)
  assert.equal(getKey('provider-a').key, 'resolved-secret')

  assert.equal(deleteKey('provider-a'), true)
  assert.equal(hasKey('provider-a'), false)
  assert.deepEqual(readChatGPTSecret(projectA), oauth, 'API-key deletion must preserve OAuth credentials')
  assert(fs.readFileSync(secretFile, 'utf8').includes('oauth-refresh'), 'OAuth credentials must be plaintext in the same YAML')

  console.log('Verified environment API keys resolve on save and read back as stored values.')
} finally {
  delete process.env.QINGS_VERIFY_API_KEY
  fs.rmSync(directory, { recursive: true, force: true })
}
