require('./register-typescript.cjs')
const { createProjectTools, getToolCatalog } = require('../src/main/llm/registry/tool-registry.ts')
const { projectToolFailure } = require('../src/main/llm/runtime/pi-tool-result-boundary.ts')
function resultReceipt(result) { return result.details.receipt }
function projectTools(context) { return createProjectTools(context, getToolCatalog().map(tool => tool.id)) }
function projectTool(context, name) { return projectTools(context).find(tool => tool.name === name) }
async function executeTool(tool, args, signal) {
  try {
    if (!tool) throw new Error('工具在当前项目授权下不可用')
    const { validateToolArguments } = await import('@earendil-works/pi-ai')
    const params = validateToolArguments(tool, { id: 'fixture', name: tool.name, arguments: args })
    const result = await tool.execute('fixture', params, signal, undefined, undefined)
    return { ...result, isError: false }
  } catch (error) {
    return { ...projectToolFailure(tool?.name ?? 'unavailable', 'fixture', error.message, '', tool ? [tool.name] : [], args), isError: true }
  }
}
async function executeProjectTool(name, context, args) { return executeTool(projectTool(context, name), args, context.signal) }
module.exports = { projectTools, projectTool, executeProjectTool, executeTool, resultReceipt }
