import { getPromptLoader, type PromptLoader } from './prompt-loader'

// These markers are introduced by the bundled template. Escaped project data
// cannot introduce another insertion point in the assembled prompt.
export const ROOT_PROMPT_SLOTS = {
  skillCatalog: '<qings_skill_catalog/>',
  memory: '<qings_memory/>',
}

export function escapePromptData(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export async function buildRootPrompt(
  name: string | undefined,
  currentProjectName: string,
  loader: PromptLoader = getPromptLoader(),
): Promise<string> {
  if (!name) return ''
  return loader.resolvePrompt(name, {
    ...ROOT_PROMPT_SLOTS,
    currentProjectName: escapePromptData(currentProjectName),
    // Older templates are still used by the prompt comparison harness.
    creativeMemory: '',
  })
}

export function withoutRetiredPromptSections(prompt: string): string {
  return prompt
    .replace(/^<qings_tool_context\/>(?:\n\n?|$)/m, '')
    .replace(/^<project_memory description="\/memory\/memory\.md 完整内容。">\n[\s\S]*?^<\/project_memory>\n\n?/m, '')
}

export function placeRootPromptSections(prompt: string, sections?: typeof ROOT_PROMPT_SLOTS): string {
  return prompt.replace(/<(qings_skill_catalog|qings_memory)\/>/g, marker =>
    (marker === ROOT_PROMPT_SLOTS.memory ? sections?.memory : sections?.skillCatalog) ?? '').trim()
}
