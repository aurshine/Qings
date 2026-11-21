import { configurePlotChains, createPlotSketch, createPlotSketchChain, deletePlotSketch, deletePlotSketchChain, listPlotSketches, plotMutationFailure, PLOT_LIBRARY_RESOURCE_ID, readPlotSketch, searchPlotSketches, renamePlotSketchChain, setPlotSketchChainOrder, updatePlotSketch, type PlotMutation } from '../project/plot-service'
import { handleTrustedIpc } from '../desktop/window'
import { requireOpenedProjectPath, projectSnapshot, projectRevision } from '../desktop/project-context'
import type { PlotCommitReply } from '../../shared/app-contracts'
import { publishResourceMutation } from './publish-resource-mutation'

export function registerSketchHandlers(): void {
  handleTrustedIpc('plotSketch:list', async (_event, projectRef: string) => {
    const root = requireOpenedProjectPath(projectRef), revision = projectRevision(root)
    return projectSnapshot(root, PLOT_LIBRARY_RESOURCE_ID, await listPlotSketches(root), revision)
  })
  handleTrustedIpc('plotSketch:read', async (_event, projectRef: string, id: string) => {
    const root = requireOpenedProjectPath(projectRef), revision = projectRevision(root)
    return projectSnapshot(root, id, await readPlotSketch(root, id), revision)
  })
  handleTrustedIpc('plotSketch:search', async (_event, projectRef: string, input: Parameters<typeof searchPlotSketches>[1]) => {
    const root = requireOpenedProjectPath(projectRef), revision = projectRevision(root)
    return projectSnapshot(root, PLOT_LIBRARY_RESOURCE_ID, await searchPlotSketches(root, input), revision)
  })
  const mutation = <Input>(handler: (root: string, input: Input) => Promise<PlotMutation>) =>
    async (event: Electron.IpcMainInvokeEvent, projectRef: string, input: Input): Promise<PlotCommitReply> => {
      const root = requireOpenedProjectPath(projectRef)
      try {
        const result = publishResourceMutation(event, projectRef, await handler(root, input))
        return { success: true, ...result, delta: projectSnapshot(projectRef, PLOT_LIBRARY_RESOURCE_ID, result.delta) }
      } catch (error) {
        return plotMutationFailure(error)
      }
    }
  handleTrustedIpc('plotSketch:configureChains', mutation(configurePlotChains))
  handleTrustedIpc('plotSketch:create', mutation(createPlotSketch))
  handleTrustedIpc('plotSketch:update', mutation(updatePlotSketch))
  handleTrustedIpc('plotSketch:delete', mutation(deletePlotSketch))
  handleTrustedIpc('plotSketch:createChain', mutation(createPlotSketchChain))
  handleTrustedIpc('plotSketch:renameChain', mutation(renamePlotSketchChain))
  handleTrustedIpc('plotSketch:deleteChain', mutation(deletePlotSketchChain))
  handleTrustedIpc('plotSketch:setChainOrder', mutation(setPlotSketchChainOrder))
}
