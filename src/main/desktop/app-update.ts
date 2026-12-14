import { app, net } from 'electron'
import { HttpSource, UpdateManager, type UpdateInfo } from 'velopack'
import { appVersion, repository } from '../../../package.json'
import { parseGithubRepository, type GithubRepository } from '../../shared/github-repository'
import { deltaPackageName, UPDATE_RATE_LIMIT_MESSAGE, type AppUpdateState } from '../../shared/app-update'
import { logWarn } from './debug-log'

const STARTUP_CHECK_DELAY_MS = 3000

interface GithubRelease {
  tag_name: string
  draft: boolean
  prerelease: boolean
  assets: Array<{ name: string }>
}

async function latestRelease(repo: GithubRepository): Promise<GithubRelease | null> {
  const response = await net.fetch(`https://api.github.com/repos/${repo.slug}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Qings' },
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  }).catch(() => { throw new Error('暂时无法连接 GitHub，请检查网络后重试') })
  // GitHub returns 404 both for absent repositories and for no published release.
  if (response.status === 404) return null
  if (response.status === 429) throw new Error(UPDATE_RATE_LIMIT_MESSAGE)
  if (response.status === 403) {
    const message = await response.json().then(body => body?.message).catch(() => undefined)
    if (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')
      || typeof message === 'string' && /(?:secondary )?rate limit/i.test(message)) {
      throw new Error(UPDATE_RATE_LIMIT_MESSAGE)
    }
  }
  if (!response.ok) throw new Error('GitHub 暂时无法检查更新，请稍后重试')
  const value: unknown = await response.json().catch(() => { throw new Error('GitHub 发布信息无效，请稍后重试') })
  if (!value || typeof value !== 'object') throw new Error('GitHub 发布信息无效')
  const release = value as Partial<GithubRelease>
  if (release.draft === true || release.prerelease === true) return null
  if (typeof release.tag_name !== 'string' || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)
    || !Array.isArray(release.assets) || !release.assets.every(asset => asset && typeof asset.name === 'string')) {
    throw new Error('最新发布信息不完整，请联系发布者')
  }
  if (!release.assets.some(asset => asset.name === 'releases.win.json')) throw new Error('最新发布缺少 Windows 更新清单，请联系发布者')
  return release as GithubRelease
}

function supportsUpdates(): boolean {
  if (process.platform !== 'win32' || !app.isPackaged) return false
  try { return !new UpdateManager(new HttpSource('https://github.com')).isPortable() }
  catch { return false } // Unpacked build.
}

function validateUpdate(manager: UpdateManager, update: UpdateInfo, release: GithubRelease): UpdateInfo {
  const appId = manager.getAppId()
  const version = release.tag_name.slice(1)
  const full = update.TargetFullRelease
  if (update.IsDowngrade || full.PackageId !== appId || full.Version !== version || full.Type !== 'Full') {
    throw new Error('更新包身份或版本无效')
  }
  const validAsset = (asset: typeof full) => /^[a-f0-9]{64}$/i.test(asset.SHA256)
    && Number.isSafeInteger(asset.Size) && asset.Size > 0 && release.assets.some(item => item.name === asset.FileName)
  if (full.FileName !== `${appId}-${version}-full.nupkg` || !validAsset(full)) throw new Error('更新包地址或校验信息无效')

  // A tag-scoped feed has no intermediate releases. Velopack can propose
  // its only delta even when the installed version skipped the required base.
  const [delta] = update.DeltasToTarget
  const base = update.BaseRelease
  if (update.DeltasToTarget.length === 1 && base?.Version === appVersion && base.PackageId === appId
    && base.Type === 'Full' && base.FileName === `${appId}-${appVersion}-full.nupkg`
    && delta.PackageId === appId && delta.Version === version && delta.Type === 'Delta'
    && delta.FileName === deltaPackageName(appId, version, appVersion) && delta.Size < full.Size && validAsset(delta)) {
    return update
  }
  return { TargetFullRelease: full, IsDowngrade: false, DeltasToTarget: [] }
}

export class AppUpdateService {
  private candidate: { manager: UpdateManager; update: UpdateInfo } | null = null
  private ready = false
  private downloadProgress: number | null = null
  private checked = false
  private checking: Promise<AppUpdateState> | null = null
  private supported?: boolean
  private startupScheduled = false
  private notify: ((state: AppUpdateState) => void) | undefined

  constructor(private readonly repositoryUrl = repository.url) {}

  state(): AppUpdateState {
    this.supported ??= supportsUpdates()
    const version = this.candidate?.update.TargetFullRelease.Version ?? null
    return { supported: this.supported, checked: this.checked, availableVersion: version, downloadProgress: this.downloadProgress,
      readyVersion: this.ready ? version : null }
  }

  scheduleStartupCheck(notify: (state: AppUpdateState) => void): void {
    this.notify = notify
    if (this.startupScheduled || !this.state().supported) return
    this.startupScheduled = true
    const timer = setTimeout(() => {
      if (this.checking || this.checked) return // A manual check already served this launch.
      void this.check().catch(error => logWarn('app.update.startupCheckFailed', { message: error instanceof Error ? error.message : 'Unknown error' }))
    }, STARTUP_CHECK_DELAY_MS)
    timer.unref()
  }

  async check(): Promise<AppUpdateState> {
    if (this.downloadProgress !== null) throw new Error('正在处理更新，请稍候')
    this.checking ??= this.checkLatest().finally(() => { this.checking = null })
    return this.checking
  }

  private async checkLatest(): Promise<AppUpdateState> {
    this.checked = false
    this.candidate = null
    this.ready = false
    this.notify?.(this.state())
    const repo = parseGithubRepository(this.repositoryUrl)
    const release = repo ? await latestRelease(repo) : null
    if (repo && release && release.tag_name !== `v${appVersion}`) {
      if (!this.state().supported) throw new Error('请使用已安装的 Qings 检查并安装更新')
      // Pin the selected tag for both check and download.
      const baseUrl = `${repo.url}/releases/download/${encodeURIComponent(release.tag_name)}/`
      const manager = new UpdateManager(new HttpSource(baseUrl, { TimeoutMilliseconds: 600000 }), {
        AllowVersionDowngrade: false, MaximumDeltasBeforeFallback: 1, ExplicitChannel: 'win',
      })
      const update = await manager.checkForUpdatesAsync()
      if (update) this.candidate = { manager, update: validateUpdate(manager, update, release) }
    }
    this.checked = true
    const state = this.state()
    this.notify?.(state)
    return state
  }

  async download(): Promise<AppUpdateState> {
    if (this.checking || this.downloadProgress !== null) throw new Error('正在处理更新，请稍候')
    if (!this.candidate) throw new Error('请先检查更新')
    if (this.ready) return this.state()
    this.downloadProgress = 0
    let downloading = true
    try {
      this.notify?.(this.state())
      await this.candidate.manager.downloadUpdateAsync(this.candidate.update, progress => {
        if (!downloading || !Number.isInteger(progress) || progress < 0 || progress > 100
          || progress === this.downloadProgress) return
        this.downloadProgress = progress
        this.notify?.(this.state())
      })
      this.ready = true
    } finally {
      downloading = false
      this.downloadProgress = null
      this.notify?.(this.state())
    }
    return this.state()
  }

  apply(): void {
    if (!this.ready || !this.candidate) throw new Error('请先下载并校验更新包')
    this.candidate.manager.waitExitThenApplyUpdate(this.candidate.update, false, true)
    this.candidate = null
    this.ready = false
  }
}

export const appUpdate = new AppUpdateService()
