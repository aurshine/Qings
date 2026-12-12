import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/controls'
import { DropdownSelect } from '../../components/ui/DropdownSelect'
import type { ChatGPTStateView } from '../../../../shared/chatgpt'
import { showError, showToast } from '../../utils/toastManager'

export function ChatGPTAccountPanel({ rootPath }: { rootPath: string | null }) {
  const [state, setState] = useState<ChatGPTStateView>({ accounts: [] })
  const [busy, setBusy] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [welcome, setWelcome] = useState(false)
  const revision = useRef(0)
  useEffect(() => {
    const current = ++revision.current
    setState({ accounts: [] }); setBusy(false); setSigningIn(false); setWelcome(false)
    if (rootPath) void window.electronAPI.getChatGPTState(rootPath).then(value => { if (revision.current === current) setState(value) }).catch(cause => { if (revision.current === current) showError('读取 ChatGPT 账号失败', cause) })
    return () => { revision.current++ }
  }, [rootPath])
  const active = state.accounts.find(account => account.id === state.activeAccountId)
  const run = async (work: () => Promise<ChatGPTStateView>, login = false) => {
    if (!rootPath || busy) return
    const current = revision.current
    setBusy(true); setSigningIn(login)
    try {
      const next = await work()
      window.dispatchEvent(new Event('qings:models-changed'))
      if (revision.current !== current) return
      setState(next)
      if (login && next.firstPlanUse) setWelcome(true)
    } catch (cause) {
      if (revision.current === current) {
        if (login && cause instanceof Error && cause.message.endsWith('ChatGPT 登录已取消或超时')) showToast('info', '登录已取消或超时')
        else showError(login ? '登录 ChatGPT 失败' : '更新 ChatGPT 账号失败', cause)
        void window.electronAPI.getChatGPTState(rootPath).then(value => { if (revision.current === current) setState(value) }).catch(() => {})
      }
    } finally { if (revision.current === current) { setBusy(false); setSigningIn(false) } }
  }
  return <div className="flex flex-col gap-3" aria-label="ChatGPT 账号">
    <p className="aw-settings-hint">登录凭据明文保存在项目根目录的 .llm.yaml。</p>
    <p className="text-sm aw-text-muted">使用符合资格的 ChatGPT Plus / Pro 套餐额度，无需 API Key。额度与其他应用共享，可在 ChatGPT 中管理本应用的用量与授权。</p>
    {!!state.accounts.length && <DropdownSelect label="ChatGPT 账号" value={state.activeAccountId ?? ''} disabled={busy}
      placeholder="选择已保存的连接" onChange={id => { void run(() => window.electronAPI.selectChatGPTAccount(rootPath!, id)) }}
      options={state.accounts.map(account => ({ value: account.id, label: `${account.label} · ${account.email ?? '待完成登录'}`,
        description: account.sharing ? '已连接 · 已授权套餐用量' : account.connected ? '已登录 · 待授权套餐用量' : '已退出 · 可重新登录',
      }))} />}
    {active && <p className="text-sm" role="status">{active.sharing ? '已连接 · 已启用 ChatGPT 套餐用量' : active.connected ? '已登录 · 尚未授权套餐用量，请继续授权' : '已退出 · 可重新登录此连接'}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="primary" data-oai-siwc-button="" disabled={!rootPath || busy} onClick={() => { void run(() => window.electronAPI.signInChatGPT(rootPath!, active?.id), true) }}>{signingIn ? '等待浏览器授权…' : 'Continue with ChatGPT'}</Button>
      {!!state.accounts.length && <Button type="button" variant="secondary" disabled={busy} onClick={() => { void run(() => window.electronAPI.signInChatGPT(rootPath!), true) }}>添加账号或工作区</Button>}
      {signingIn && <Button type="button" variant="secondary" onClick={() => { void window.electronAPI.cancelChatGPTSignIn(rootPath!).catch(cause => showError('取消登录失败', cause)) }}>取消登录</Button>}
      {active?.connected && <Button type="button" variant="secondary" disabled={busy} onClick={() => { void run(async () => {
        const result = await window.electronAPI.signOutChatGPT(rootPath!, active.id)
        if (!result.revoked) showToast('warning', '已退出本机账号，但未确认远端会话撤销；请在 ChatGPT 设置中断开应用。')
        return result.state
      }) }}>退出登录</Button>}
      <Button type="button" variant="secondary" disabled={!rootPath} onClick={() => { void window.electronAPI.openChatGPTUsage(rootPath!).catch(cause => showError('打开 ChatGPT 用量页面失败', cause)) }}>管理 ChatGPT 用量</Button>
      <Button type="button" variant="secondary" disabled={busy || !active?.sharing} onClick={() => window.dispatchEvent(new Event('qings:refresh-models'))}>刷新模型</Button>
    </div>
    {welcome && <div role="dialog" aria-label="已启用 ChatGPT 套餐" className="aw-settings-inset rounded-xl p-4">
      <p className="font-medium">正在使用你的 ChatGPT 套餐</p><p className="mt-1 text-sm aw-text-muted">本应用符合条件的 AI 请求将使用你的 ChatGPT 套餐或可用余额。可随时在 ChatGPT 设置中管理用量。</p>
      <Button type="button" variant="primary" className="mt-3" onClick={() => setWelcome(false)}>知道了</Button>
    </div>}
  </div>
}
