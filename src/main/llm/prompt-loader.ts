import { readFileSync, existsSync } from 'fs'
import { join } from 'path'

// Only whole-line slots are interpolated; inserted text is never parsed again.
export function renderPrompt(content: string, variables: Record<string, string>, name = 'inline'): string {
  return content.replace(/^([ \t]*)\{(\w+)\}[ \t]*$/gm, (_match, _indent, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(variables, key)) {
      throw new Error(`Prompt ${name} is missing variable: ${key}`)
    }
    return variables[key]
  })
}

export class PromptLoader {
  private cache = new Map<string, string>()
  constructor(private promptsDir: string) {}

  loadContent(name: string): string {
    if (!/^[a-zA-Z0-9_-]+$/.test(name)) throw new Error(`Invalid prompt name: ${name}`)
    const cached = this.cache.get(name)
    if (cached !== undefined) return cached
    const filePath = join(this.promptsDir, `${name}.md`)
    if (!existsSync(filePath)) throw new Error(`Prompt template file not found: ${filePath}`)
    const content = readFileSync(filePath, 'utf-8').replace(/\r\n/g, '\n')
    this.cache.set(name, content)
    return content
  }

  async resolvePrompt(name: string, variables: Record<string, string> = {}): Promise<string> {
    return renderPrompt(this.loadContent(name), variables, name).trim()
  }
}

let promptLoaderInstance: PromptLoader | null = null
export function getPromptLoader(): PromptLoader {
  if (!promptLoaderInstance) throw new Error('PromptLoader not initialized. Call initPromptLoader() first.')
  return promptLoaderInstance
}
export function initPromptLoader(appRootPath: string): PromptLoader {
  promptLoaderInstance = new PromptLoader(join(appRootPath, 'prompts'))
  return promptLoaderInstance
}
