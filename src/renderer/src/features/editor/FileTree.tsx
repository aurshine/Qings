import React, { useRef, useState } from 'react'
import { File, ChevronDown, ChevronRight } from 'lucide-react'
import type { FileNode } from '../../global'
import type { useContextMenu } from '../../components/ui/ContextMenu'
import { canMoveTreeEntry, type TreePosition } from './file-tree-navigation'

type DropKind = 'into' | TreePosition
type DropTarget = { path: string; kind: DropKind }

interface FileTreeProps {
  fileTree: FileNode[]
  activeFilePath?: string
  revealedPath?: string
  arranging: boolean
  expandedFolders: Set<string>
  toggleFolder: (path: string) => void
  focusedPath: string
  setFocusedPath: (path: string) => void
  onFileSelect: (path: string) => void
  onMove: (source: FileNode, destination: string) => void
  onReorder: (nodes: FileNode[], source: FileNode, target: FileNode, position: TreePosition) => void
  bindContextMenu: ReturnType<typeof useContextMenu<FileNode>>['bind']
}

export function FileTree({ fileTree, activeFilePath, revealedPath, arranging, expandedFolders, toggleFolder, focusedPath, setFocusedPath, onFileSelect, onMove, onReorder, bindContextMenu }: FileTreeProps) {
  const visiblePaths = (nodes: FileNode[]): string[] => nodes.flatMap(node => [node.path,
    ...(node.isDirectory && expandedFolders.has(node.path) ? visiblePaths(node.children ?? []) : [])])
  const treePaths = visiblePaths(fileTree)
  const treeFocusPath = [focusedPath, activeFilePath, treePaths[0]].find(path => path && treePaths.includes(path))
  const dragSource = useRef<FileNode | null>(null)
  const [dragPath, setDragPath] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)

  const handleTreeKey = (event: React.KeyboardEvent<HTMLDivElement>, node: FileNode, level: number, isExpanded: boolean) => {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
    bindContextMenu(node).onKeyDown(event);
    const tree = event.currentTarget.closest('[role="tree"]')!;
    const rows = Array.from(tree.querySelectorAll<HTMLElement>('[role="treeitem"]'));
    const index = rows.indexOf(event.currentTarget);
    const focus = (row?: HTMLElement) => row?.focus();
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(event.key)) event.preventDefault();
    if (event.key === 'ArrowDown') focus(rows[index + 1]);
    else if (event.key === 'ArrowUp') focus(rows[index - 1]);
    else if (event.key === 'Home') focus(rows[0]);
    else if (event.key === 'End') focus(rows.at(-1));
    else if (event.key === 'ArrowRight' && node.isDirectory) {
      if (!isExpanded) toggleFolder(node.path);
      else if (Number(rows[index + 1]?.getAttribute('aria-level')) > level + 1) focus(rows[index + 1]);
    } else if (event.key === 'ArrowLeft') {
      if (node.isDirectory && isExpanded) toggleFolder(node.path);
      else focus(rows.slice(0, index).reverse().find(row => Number(row.getAttribute('aria-level')) < level + 1));
    } else if (event.key === 'Enter' || event.key === ' ') onFileSelect(node.path);
  };

  const rowDropKind = (event: React.DragEvent<HTMLDivElement>, node: FileNode): DropKind | null => {
    const source = dragSource.current
    if (!source || arranging || source.path === node.path) return null
    const sameParent = source.parentId === node.parentId
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = (event.clientY - rect.top) / rect.height
    if (node.isDirectory && canMoveTreeEntry(source, node.path) && (!sameParent || (ratio > 0.25 && ratio < 0.75))) return 'into'
    return sameParent ? (ratio < 0.5 ? 'before' : 'after') : null
  }

  const branchEndDropKind = (node: FileNode): TreePosition | null => {
    const source = dragSource.current
    return source && !arranging && source.path !== node.path && source.parentId === node.parentId ? 'after' : null
  }

  const previewDrop = (event: React.DragEvent<HTMLDivElement>, node: FileNode, kind: DropKind | null) => {
    if (!dragSource.current) return
    event.dataTransfer.dropEffect = kind ? 'move' : 'none'
    if (kind) {
      event.preventDefault()
      event.stopPropagation()
    }
    setDropTarget(current => {
      if (!kind) return null
      return current?.path === node.path && current.kind === kind ? current : { path: node.path, kind }
    })
  }

  const leaveDrop = (event: React.DragEvent<HTMLDivElement>, node: FileNode) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    setDropTarget(current => current?.path === node.path ? null : current)
  }

  const clearDrag = () => {
    dragSource.current = null
    setDragPath(null)
    setDropTarget(null)
  }

  const drop = (event: React.DragEvent<HTMLDivElement>, node: FileNode, siblings: FileNode[], kind: DropKind | null) => {
    const source = dragSource.current
    if (!source || !kind) return
    event.preventDefault()
    event.stopPropagation()
    clearDrag()
    if (kind === 'into') onMove(source, node.path)
    else onReorder(siblings, source, node, kind)
  }

  const renderTree = (nodes: FileNode[], level: number = 0, groupId?: string) => {
    return (
      <ul id={groupId} className="space-y-1" role={level === 0 ? 'tree' : 'group'} aria-label={level === 0 ? '项目文件树' : undefined}>
        {nodes.map((node) => {
          const isExpanded = expandedFolders.has(node.path);
          const isActive = activeFilePath === node.path;
          const kind = dropTarget?.path === node.path ? dropTarget.kind : undefined;

          return (
            <li key={node.path} className="file-tree-branch" role="none" data-insert={kind === 'into' ? undefined : kind}
              style={{ '--file-tree-indent': `${level * 14 + 10}px` } as React.CSSProperties}>
              <div
                role="treeitem"
                aria-label={node.name}
                aria-level={level + 1}
                aria-expanded={node.isDirectory ? isExpanded : undefined}
                aria-owns={node.isDirectory && isExpanded ? `tree-group-${node.id}` : undefined}
                aria-selected={isActive}
                aria-haspopup="menu"
                data-tree-path={node.path}
                tabIndex={node.path === treeFocusPath ? 0 : -1}
                onFocus={event => { if (event.target === event.currentTarget) setFocusedPath(node.path); }}
                onKeyDown={event => handleTreeKey(event, node, level, isExpanded)}
                className={`file-tree-row aw-navigation-item ${node.isDirectory ? 'is-folder' : 'is-file'} ${isActive ? 'is-active' : ''} ${kind === 'into' ? 'is-drop-target' : ''} ${dragPath === node.path ? 'is-dragging' : ''}`}
                data-revealed={revealedPath === node.path || undefined}
                draggable={!arranging}
                onDragStart={e => {
                  if (arranging) { e.preventDefault(); return; }
                  dragSource.current = node;
                  setDragPath(node.path);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', node.path);
                }}
                onDragEnd={clearDrag}
                onDragOver={event => previewDrop(event, node, rowDropKind(event, node))}
                onDragLeave={event => leaveDrop(event, node)}
                onDrop={event => drop(event, node, nodes, rowDropKind(event, node))}
                onClick={() => onFileSelect(node.path)}
                onContextMenu={bindContextMenu(node).onContextMenu}
              >
                {node.isDirectory ? (
                  <button type="button" tabIndex={-1} aria-label={isExpanded ? `折叠${node.name}` : `展开${node.name}`} aria-expanded={isExpanded} onClick={event => { event.stopPropagation(); toggleFolder(node.path); }} className="file-tree-row-icon file-tree-row-icon--folder">{isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
                ) : (
                  <span className="file-tree-row-icon" aria-hidden="true"><File size={15} /></span>
                )}
                <span className="file-tree-row-label">{node.isDirectory ? node.name : node.name.replace(/\.md$/i, '')}</span>
              </div>

              {node.isDirectory && isExpanded && node.children && (
                <div>{renderTree(node.children, level + 1, `tree-group-${node.id}`)}</div>
              )}
              {dragPath && isExpanded && Boolean(node.children?.length) && branchEndDropKind(node) && <div className="file-tree-branch-end" aria-hidden="true"
                onDragOver={event => previewDrop(event, node, branchEndDropKind(node))}
                onDragLeave={event => leaveDrop(event, node)}
                onDrop={event => drop(event, node, nodes, branchEndDropKind(node))} />}
            </li>
          );
        })}
      </ul>
    );
  };

  return renderTree(fileTree)
}
