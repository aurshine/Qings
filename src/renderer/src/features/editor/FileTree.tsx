import React, { useMemo, useState } from 'react'
import { File, Folder, ChevronDown, ChevronRight } from 'lucide-react'
import type { ManuscriptSearchResult } from '../../../../shared/manuscript'
import { Button } from '../../components/ui/controls'
import type { FileNode } from '../../global'
import type { useContextMenu } from '../../components/ui/ContextMenu'
import { canMoveTreeEntry, type TreePosition } from './file-tree-navigation'

type DropKind = 'into' | TreePosition
type DropTarget = { path: string; kind: DropKind }

function searchExcerpt(text: string, query: string) {
  const offset = text.indexOf(query);
  if (offset < 0) return text;
  const end = offset + query.length;
  const before = text.slice(Math.max(0, offset - 6), offset).replace(/^[\uDC00-\uDFFF]/u, '');
  const after = text.slice(end, end + 80).replace(/[\uD800-\uDBFF]$/u, '');
  return <>{offset > before.length && '…'}{before}<mark>{text.slice(offset, end)}</mark>{after}{end + after.length < text.length && '…'}</>;
}

interface FileTreeProps {
  search?: { query: string; groups: Map<string, ManuscriptSearchResult[]>; pending: boolean }
  fileTree: FileNode[]
  activeFilePath?: string
  revealedPath?: string
  arranging: boolean
  expandedFolders: Set<string>
  toggleFolder: (path: string) => void
  focusedPath: string
  setFocusedPath: (path: string) => void
  onFileSelect: (path: string, line?: number) => void
  onMove: (source: FileNode, destination: string) => void
  onReorder: (nodes: FileNode[], source: FileNode, target: FileNode, position: TreePosition) => void
  bindContextMenu: ReturnType<typeof useContextMenu<FileNode>>['bind']
}

export function FileTree({ fileTree, search, activeFilePath, revealedPath, arranging, expandedFolders, toggleFolder, focusedPath, setFocusedPath, onFileSelect, onMove, onReorder, bindContextMenu }: FileTreeProps) {
  const treePaths = useMemo(() => {
    const paths = new Set<string>()
    const visit = (nodes: FileNode[]) => {
      for (const node of nodes) {
        paths.add(node.path)
        if (node.isDirectory && expandedFolders.has(node.path)) visit(node.children ?? [])
      }
    }
    visit(fileTree)
    return paths
  }, [fileTree, expandedFolders])
  const treeFocusPath = [focusedPath, activeFilePath, fileTree[0]?.path].find(path => path && treePaths.has(path))
  const [dragSource, setDragSource] = useState<FileNode | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)

  const handleTreeKey = (event: React.KeyboardEvent<HTMLElement>, level: number, node?: FileNode, expandable = false, isExpanded = false) => {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
    if (node) bindContextMenu(node).onKeyDown(event);
    else if (event.key === 'Enter' || event.key === ' ') return;
    const tree = event.currentTarget.closest('[role="tree"]')!;
    const rows = Array.from(tree.querySelectorAll<HTMLElement>('[role="treeitem"]'));
    const index = rows.indexOf(event.currentTarget);
    const focus = (row?: HTMLElement) => row?.focus();
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(event.key)) event.preventDefault();
    if (event.key === 'ArrowDown') focus(rows[index + 1]);
    else if (event.key === 'ArrowUp') focus(rows[index - 1]);
    else if (event.key === 'Home') focus(rows[0]);
    else if (event.key === 'End') focus(rows.at(-1));
    else if (event.key === 'ArrowRight' && node && expandable) {
      if (!isExpanded) toggleFolder(node.path);
      else if (Number(rows[index + 1]?.getAttribute('aria-level')) > level + 1) focus(rows[index + 1]);
    } else if (event.key === 'ArrowLeft') {
      if (node && isExpanded) toggleFolder(node.path);
      else focus(rows.slice(0, index).reverse().find(row => Number(row.getAttribute('aria-level')) < level + 1));
    } else if (node && (event.key === 'Enter' || event.key === ' ')) onFileSelect(node.path);
  };

  const canInsertBeside = (node: FileNode) =>
    dragSource && !arranging && dragSource.path !== node.path &&
    (dragSource.parentPath === node.parentPath || canMoveTreeEntry(dragSource, node.parentPath))

  const rowDropKind = (event: React.DragEvent<HTMLDivElement>, node: FileNode): DropKind | null => {
    if (!dragSource || !canInsertBeside(node)) return null
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = (event.clientY - rect.top) / rect.height
    if (node.isDirectory && ratio > 0.25 && ratio < 0.75) {
      return canMoveTreeEntry(dragSource, node.path) ? 'into' : null
    }
    return ratio < 0.5 ? 'before' : 'after'
  }

  const previewDrop = (event: React.DragEvent<HTMLElement>, node: FileNode, kind: DropKind | null) => {
    if (!dragSource) return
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

  const leaveDrop = (event: React.DragEvent<HTMLElement>, node: FileNode) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    setDropTarget(current => current?.path === node.path ? null : current)
  }

  const clearDrag = () => {
    setDragSource(null)
    setDropTarget(null)
  }

  const drop = (event: React.DragEvent<HTMLElement>, node: FileNode, siblings: FileNode[], kind: DropKind | null) => {
    if (!dragSource || !kind) return
    event.preventDefault()
    event.stopPropagation()
    clearDrag()
    if (kind === 'into') onMove(dragSource, node.path)
    else onReorder(siblings, dragSource, node, kind)
  }

  const afterBranch = (node: FileNode, siblings: FileNode[]) => ({
    onDragOver: (event: React.DragEvent<HTMLElement>) => previewDrop(event, node, 'after'),
    onDragLeave: (event: React.DragEvent<HTMLElement>) => leaveDrop(event, node),
    onDrop: (event: React.DragEvent<HTMLElement>) => drop(event, node, siblings, 'after'),
  })

  const renderTree = (nodes: FileNode[], level: number = 0, parent?: FileNode) => {
    const lastRoot = level === 0 ? nodes.at(-1) : undefined
    return (
      <ul id={parent ? `tree-group-${parent.path}` : undefined} className="space-y-1" data-dragging={level === 0 && dragSource ? true : undefined}
        role={level === 0 ? 'tree' : 'group'} aria-label={level === 0 ? '项目文件树' : undefined}>
        {parent && search?.groups.get(parent.path)?.map(result => (
          <li key={result.line} role="none">
            <Button className="explorer-search-hit" data-source={parent.path} role="treeitem" tabIndex={-1}
              aria-level={level + 1} disabled={search.pending} onKeyDown={event => handleTreeKey(event, level)}
              onClick={() => onFileSelect(result.path, result.line)}>
              <span className="explorer-search-hit-line">第 {result.line} 行</span>
              <span className="explorer-search-hit-preview">{searchExcerpt(result.text, search.query)}</span>
            </Button>
          </li>
        ))}
        {nodes.map((node) => {
          const hits = search?.groups.get(node.path)?.length ?? 0;
          const expandable = search ? Boolean(hits || node.children?.length) : node.isDirectory;
          const index = search ? node.name.toLowerCase().indexOf(search.query.toLowerCase()) : -1;
          const title = node.name.replace(/\.md$/i, '');
          const showExtension = search && index >= 0 && index + search.query.length > title.length;
          const name = node.isDirectory || showExtension ? node.name : title;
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
                aria-expanded={expandable ? isExpanded : undefined}
                aria-owns={expandable && isExpanded ? `tree-group-${node.path}` : undefined}
                aria-selected={isActive}
                aria-haspopup="menu"
                data-tree-path={node.path}
                tabIndex={node.path === treeFocusPath ? 0 : -1}
                onFocus={event => { if (event.target === event.currentTarget) setFocusedPath(node.path); }}
                onKeyDown={event => handleTreeKey(event, level, node, expandable, isExpanded)}
                className={`file-tree-row aw-navigation-item ${node.isDirectory ? 'is-folder' : 'is-file'} ${isActive ? 'is-active' : ''} ${kind === 'into' ? 'is-drop-target' : ''} ${dragSource?.path === node.path ? 'is-dragging' : ''}`}
                data-revealed={revealedPath === node.path || undefined}
                draggable={!arranging}
                onDragStart={e => {
                  if (arranging) { e.preventDefault(); return; }
                  setDragSource(node);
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
                {expandable ? (
                  <button type="button" tabIndex={-1} aria-label={isExpanded ? `折叠${node.name}` : `展开${node.name}`} aria-expanded={isExpanded} onClick={event => { event.stopPropagation(); toggleFolder(node.path); }} className="file-tree-row-icon file-tree-row-icon--folder">{isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
                ) : (
                  <span className="file-tree-row-icon" aria-hidden="true">{node.isDirectory ? <Folder size={15} /> : <File size={15} />}</span>
                )}
                <span className="file-tree-row-label">{search && index >= 0
                  ? <>{name.slice(0, index)}<mark>{name.slice(index, index + search.query.length)}</mark>{name.slice(index + search.query.length)}</>
                  : name}</span>
                {hits > 0 && <span className="file-tree-count">{hits}</span>}
              </div>

              {isExpanded && expandable && renderTree(node.children ?? [], level + 1, node)}
              {isExpanded && Boolean(node.children?.length) && canInsertBeside(node) &&
                <div className="file-tree-branch-end" aria-hidden="true" {...afterBranch(node, nodes)} />}
            </li>
          );
        })}
        {lastRoot && canInsertBeside(lastRoot) &&
          <li className="file-tree-root-end" aria-hidden="true" {...afterBranch(lastRoot, nodes)} />}
      </ul>
    );
  };

  return renderTree(fileTree)
}
