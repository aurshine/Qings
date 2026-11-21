export interface AppUpdateState {
  supported: boolean
  checked: boolean
  availableVersion: string | null
  readyVersion: string | null
  noticeVersion: string | null
}
