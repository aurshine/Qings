import { getPromptLoader, type PromptLoader } from './prompt-loader'

function escapePromptData(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export async function buildRootPrompt(
  name: string | undefined,
  environment: { currentProjectName: string; activeFilePath: string; creativeMemory: string },
  loader: PromptLoader = getPromptLoader(),
): Promise<string> {
  if (!name) return ''
  return loader.resolvePrompt(name, {
    currentProjectName: escapePromptData(environment.currentProjectName),
    activeFilePath: escapePromptData(environment.activeFilePath),
    creativeMemory: escapePromptData(environment.creativeMemory),
  })
}
