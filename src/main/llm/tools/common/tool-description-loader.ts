import path from 'path'
import { PromptLoader, renderPrompt } from '../../prompt-loader'
import { getAiResourcesRoot } from '../../runtime/runtime-config'

let cachedRoot: string | undefined
let loader: PromptLoader | undefined

export function renderToolDescription(toolId: string, variables: Record<string, string> = {}): string {
  const root = getAiResourcesRoot()
  if (!loader || cachedRoot !== root) {
    loader = new PromptLoader(path.join(root, 'tool-descriptions'))
    cachedRoot = root
  }
  return renderPrompt(loader.loadContent(toolId), variables, `tool:${toolId}`).trim()
}
