import { app, net } from 'electron'
import { HttpSource, UpdateManager, type UpdateInfo } from 'velopack'
import { repository } from '../../../package.json'
import { parseGithubRepository, type GithubRepository } from '../../shared/github-repository'
import { UPDATE_RATE_LIMIT_MESSAGE, type AppUpdateState } from '../../shared/app-update'
import fs from 'node:fs'
import path from 'node:path'
import { writeTextFileAtomicSync } from './atomic-write'
import { logWarn } from './debug-log'

const STARTUP_CHECK_DELAY_MS = 30000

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

export class AppUpdateService {
  private candidate: { manager: UpdateManager; update: UpdateInfo } | null = null
  private ready = false
  private downloadProgress: number | null = null
  private checked = false
  private busy = false
  private dismissedVersion: string | null = null
  private startupScheduled = false
  private notify: ((state: AppUpdateState) => void) | undefined

  constructor(private readonly repositoryUrl = repository.url) {}

  state(): AppUpdateState {
    let supported = false
    if (process.platform === 'win32' && app.isPackaged) {
      try { supported = !new UpdateManager(new HttpSource('https://github.com')).isPortable() } catch { /* Unpacked build. */ }
    }
    const version = this.candidate?.update.TargetFullRelease.Version ?? null
    return { supported, checked: this.checked, availableVersion: version, downloadProgress: this.downloadProgress,
      readyVersion: this.ready ? version : null,
      noticeVersion: version !== this.dismissedVersion ? version : null }
  }

  scheduleStartupCheck(notify: (state: AppUpdateState) => void): void {
    this.notify = notify
    if (this.startupScheduled || !this.state().supported) return
    this.startupScheduled = true
    try {
      const file = this.noticeFile()
      if (fs.statSync(file).size <= 4096) {
        const saved: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (typeof saved === 'string' && /^\d+\.\d+\.\d+$/.test(saved)) this.dismissedVersion = saved
      }
    } catch { /* No preference, or invalid local preference. */ }
    const timer = setTimeout(() => {
      if (this.busy || this.checked) return // A manual check already served this launch.
      void this.check().catch(error => logWarn('app.update.startupCheckFailed', { message: error instanceof Error ? error.message : 'Unknown error' }))
    }, STARTUP_CHECK_DELAY_MS)
    timer.unref()
  }

  private noticeFile(): string { return path.join(app.getPath('userData'), 'update-notice.json') }

  dismissNotice(): AppUpdateState {
    const version = this.candidate?.update.TargetFullRelease.Version
    if (version) {
      writeTextFileAtomicSync(this.noticeFile(), JSON.stringify(version) + '\n')
      this.dismissedVersion = version
    }
    const state = this.state()
    this.notify?.(state)
    return state
  }

  async check(): Promise<AppUpdateState> {
    if (this.busy) throw new Error('正在处理更新，请稍候')
    this.busy = true
    this.checked = false
    this.candidate = null
    this.ready = false
    this.notify?.(this.state())
    try {
      const repo = parseGithubRepository(this.repositoryUrl)
      const release = repo ? await latestRelease(repo) : null
      if (repo && release) {
        if (!this.state().supported) throw new Error('请使用已安装的 Qings 检查并安装更新')
        // Pin the exact latest tag for both check and download. A new release
        // published during the download cannot change the selected package.
        const baseUrl = `${repo.url}/releases/download/${encodeURIComponent(release.tag_name)}/`
        const manager = new UpdateManager(new HttpSource(baseUrl, { TimeoutMilliseconds: 600000 }), {
          AllowVersionDowngrade: false, MaximumDeltasBeforeFallback: 0, ExplicitChannel: 'win',
        })
        const update = await manager.checkForUpdatesAsync()
        if (update) {
          if (update.IsDowngrade || update.TargetFullRelease.PackageId !== manager.getAppId()
            || update.TargetFullRelease.Version !== release.tag_name.slice(1)) throw new Error('更新包身份或版本无效')
          for (const asset of [update.TargetFullRelease, ...update.DeltasToTarget]) {
            if (asset.PackageId !== manager.getAppId() || !/^[^\\/:\0]+\.nupkg$/i.test(asset.FileName)
              || !/^[a-f0-9]{64}$/i.test(asset.SHA256) || !Number.isSafeInteger(asset.Size) || asset.Size <= 0
              || !release.assets.some(item => item.name === asset.FileName)) throw new Error('更新包地址或校验信息无效')
          }
          this.candidate = { manager, update }
        }
      }
      this.checked = true
      const state = this.state()
      this.notify?.(state)
      return state
    } finally { this.busy = false }
  }

  async download(): Promise<AppUpdateState> {
    if (this.busy) throw new Error('正在处理更新，请稍候')
    if (!this.candidate) throw new Error('请先检查更新')
    if (this.ready) return this.state()
    this.busy = true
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
      this.busy = false
      this.notify?.(this.state())
    }
    return this.state()
  }

  apply(): void {
    if (this.busy || !this.ready || !this.candidate) throw new Error('请先下载并校验更新包')
    this.candidate.manager.waitExitThenApplyUpdate(this.candidate.update, false, true)
    this.candidate = null
    this.ready = false
  }
}

export const appUpdate = new AppUpdateService()
