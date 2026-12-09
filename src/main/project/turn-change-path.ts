const TURN_ID = /^[a-zA-Z0-9_-]{1,160}$/
export const TURN_CHANGES_DIRECTORY = 'turn-changes'

export function turnChangeRecordAddress(id: string): string {
  if (typeof id !== 'string' || !TURN_ID.test(id)) throw new Error('对话轮次标识无效')
  return `${TURN_CHANGES_DIRECTORY}/${id}.json`
}

export function isTurnChangeRecordAddress(address: string): boolean {
  return address.startsWith(`${TURN_CHANGES_DIRECTORY}/`) && address.endsWith('.json')
    && TURN_ID.test(address.slice(TURN_CHANGES_DIRECTORY.length + 1, -'.json'.length))
}
