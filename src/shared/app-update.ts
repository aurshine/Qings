export const UPDATE_RATE_LIMIT_MESSAGE = '更新检查暂时达到 GitHub 访问上限，请稍后重试'

// Each pinned release offers a single patch, valid only for this exact base.
export function deltaPackageName(appId: string, version: string, baseVersion: string): string {
  return `${appId}-${version}-from-${baseVersion}-delta.nupkg`
}

export interface AppUpdateState {
  supported: boolean
  checked: boolean
  availableVersion: string | null
  downloadProgress: number | null
  readyVersion: string | null
}
