import type { ChatBodyPart } from './app-contracts'

export const chatImageName = (number: number) => `图 ${number}`
export const chatImageLabel = (name: string) => `〔${name}〕`

export function nameNewChatImages(assetIds: string[], nextNumber: number) {
  return new Map(assetIds.map((id, offset) => [id, chatImageName(nextNumber + offset)]))
}

export function renderChatBody(parts: readonly ChatBodyPart[], imageName: (assetId: string) => string): string {
  return parts.map(part => part.type === 'text' ? part.text : chatImageLabel(imageName(part.assetId))).join('')
}
