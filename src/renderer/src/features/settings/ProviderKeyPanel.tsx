import { useLayoutEffect, useRef, useState } from 'react'
import { Eye, KeyRound } from 'lucide-react'
import { Button, Input } from '../../components/ui/controls'
import { API_KEY_CHANGED_EVENT } from '../../constants'
import { showError } from '../../utils/toastManager'

export function ProviderKeyPanel({ rootPath, provider, configured }: { rootPath: string; provider: string; configured: boolean }) {
  return <div className="aw-ai-surface">
    <div className="aw-ai-group-heading aw-ai-key-heading">
      <h4><KeyRound size={16} aria-hidden="true" />API 密钥</h4>
      <span className="aw-ai-credential-status">{configured ? '密钥已保存' : '未配置密钥'}</span>
    </div>
    <KeyEditor rootPath={rootPath} provider={provider} configured={configured} />
  </div>
}

function KeyEditor({ rootPath, provider, configured }: { rootPath: string; provider: string; configured: boolean }) {
  const reference = `$${provider.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}_API_KEY`
  const [apiKey, setApiKey] = useState(configured ? '' : reference)
  const [visible, setVisible] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const revision = useRef(0)
  useLayoutEffect(() => {
    setApiKey(configured ? '' : reference)
    setVisible(false)
    setLoaded(false)
    return () => { revision.current++ }
  }, [configured, reference])

  const refresh = () => window.dispatchEvent(new CustomEvent(API_KEY_CHANGED_EVENT, { detail: { endpoint: provider } }))
  const save = async () => {
    if (!apiKey.trim() || busy) return
    setBusy(true)
    try {
      const result = await window.electronAPI.setApiKey(rootPath, provider, apiKey.trim())
      if (!result.ok) { showError('API Key 保存失败', result.error); return }
      setApiKey(''); setVisible(false); setLoaded(false)
      refresh()
    } catch (error) { showError('API Key 保存失败', error) }
    finally { setBusy(false) }
  }
  const clear = async () => {
    setBusy(true)
    try {
      if (!await window.electronAPI.deleteApiKey(rootPath, provider)) { showError('API Key 清除失败'); return }
      setApiKey(reference); setVisible(false); setLoaded(false)
      refresh()
    } catch (error) { showError('API Key 清除失败', error) }
    finally { setBusy(false) }
  }
  const toggleVisibility = async () => {
    if (visible) {
      setVisible(false)
      if (loaded) { setApiKey(''); setLoaded(false) }
      return
    }
    if (apiKey) { setVisible(true); return }
    if (!configured) return
    const current = revision.current
    setBusy(true)
    try {
      const result = await window.electronAPI.getApiKey(rootPath, provider)
      if (revision.current === current && result.key) { setApiKey(result.key); setLoaded(true); setVisible(true) }
    } catch (error) { if (revision.current === current) showError('读取 API Key 失败', error) }
    finally { setBusy(false) }
  }

  return <form className="aw-ai-key-form" onSubmit={event => { event.preventDefault(); void save() }}>
    <div className="aw-key-input"><Input aria-label="API Key" type={visible ? 'text' : 'password'} value={apiKey} disabled={busy}
      onChange={event => { setApiKey(event.target.value); setLoaded(false) }} placeholder={configured ? '••••••••••••••••' : 'API Key 或 $环境变量名'} /></div>
    <div className="aw-ai-form-actions">
      <Button variant="secondary" disabled={busy || (!apiKey && !configured)} onClick={() => { void toggleVisibility() }}>
        <Eye size={15} aria-hidden="true" />{visible ? '隐藏' : configured && !apiKey ? '读取' : '显示'}
      </Button>
      <Button type="submit" variant="primary" disabled={busy || !apiKey.trim()}>保存</Button>
      {configured && <Button variant="danger" disabled={busy} onClick={() => { void clear() }}>清除</Button>}
    </div>
  </form>
}
