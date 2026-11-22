export const UPDATE_RATE_LIMIT_MESSAGE = '更新检查暂时达到 GitHub 访问上限，请稍后重试'

export interface AppUpdateState {
  supported: boolean
  checked: boolean
  availableVersion: string | null
  downloadProgress: number | null
  readyVersion: string | null
  noticeVersion: string | null
}
