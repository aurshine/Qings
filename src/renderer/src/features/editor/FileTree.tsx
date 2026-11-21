import React, { useState } from 'react'
import { File, ChevronDown, ChevronRight } from 'lucide-react'
import type { FileNode } from '../../global'
import { showToast } from '../../utils/toastManager'
import type { useContextMenu } from '../../components/ui/ContextMenu'
import { filterFileTree } from './file-tree-model'

interface FileTreeProps {
  fileTree: FileNode[]
  rootPath: string
  activeFilePath?: string
  expandedFolders: Set<string>
  toggleFolder: (path: string) => void
  focusedPath: string
  setFocusedPath: (path: string) => void
  needle: string
  allowDrag: boolean
  onFileSelect: (path: string) => void
  loadTree: (root: string) => Promise<void>
  performMutation: <T>(operation: () => Promise<T>) => Promise<T | null>
  onRelocate: (oldPath: string, newPath?: string) => void
  bindContextMenu: ReturnType<typeof useContextMenu<FileNode>>['bind']
}

export function FileTree({ fileTree, rootPath, activeFilePath, expandedFolders, toggleFolder, focusedPath, setFocusedPath, needle, allowDrag, onFileSelect, loadTree, performMutation, onRelocate, bindContextMenu }: FileTreeProps) {
  const filterNodes = (nodes: FileNode[]) => filterFileTree(nodes, needle)
  const visiblePaths = (nodes: FileNode[]): string[] => filterNodes(nodes).flatMap(node => [node.path,
    ...(node.isDirectory && (expandedFolders.has(node.path) || needle) ? visiblePaths(node.children ?? []) : [])])
  const treePaths = visiblePaths(fileTree)
  const treeFocusPath = [focusedPath, activeFilePath, treePaths[0]].find(path => path && treePaths.includes(path))
  const [dragNode, setDragNode] = useState<FileNode | null>(null);
  const [dragOverPath, setDragOverPath] = useState<string | null>(null);
  const [dragSortTarget, setDragSortTarget] = useState<{ path: string; position: 'before' | 'after' } | null>(null);

  const isDescendant = (parentPath: string, childPath: string): boolean => {
    const normalizedParent = parentPath.replace(/\\/g, '/');
    const normalizedChild = childPath.replace(/\\/g, '/');
    return normalizedChild.startsWith(normalizedParent + '/');
  };

  const getParentPath = (itemPath: string): string => {
    const normalized = itemPath.replace(/\\/g, '/');
    const lastSeparator = normalized.lastIndexOf('/');
    return lastSeparator >= 0 ? itemPath.slice(0, lastSeparator) : '';
  };

  const isSameParent = (sourcePath: string, targetPath: string): boolean => {
    return getParentPath(sourcePath).replace(/\\/g, '/') === getParentPath(targetPath).replace(/\\/g, '/');
  };

  const handleReorder = async (
    siblingNodes: FileNode[],
    sourceNode: FileNode,
    targetNode: FileNode,
    position: 'before' | 'after'
  ) => {
    if (!rootPath || sourceNode.path === targetNode.path || !isSameParent(sourceNode.path, targetNode.path)) return;

    const sourceIndex = siblingNodes.findIndex(item => item.path === sourceNode.path);
    const targetIndex = siblingNodes.findIndex(item => item.path === targetNode.path);
    if (sourceIndex < 0 || targetIndex < 0) return;

    const nextOrder = [...siblingNodes];
    const [movedNode] = nextOrder.splice(sourceIndex, 1);
    const targetIndexAfterRemoval = nextOrder.findIndex(item => item.path === targetNode.path);
    const insertIndex = position === 'before' ? targetIndexAfterRemoval : targetIndexAfterRemoval + 1;
    nextOrder.splice(insertIndex, 0, movedNode);

    const result = await window.electronAPI.setFileTreeOrder(
      rootPath,
      targetNode.parentId,
      nextOrder.map(item => item.id)
    );

    if (result.success) {
      loadTree(rootPath);
    } else {
      showToast('error', `保存排序失败: ${result.error}`);
    }
  };

  /**
   * 递归渲染树节点。
   *
   * 子目录的新建和文件管理统一通过右键菜单操作。
   * 按钮的 onClick 中调用 e.stopPropagation 防止触发目录的折叠/展开。
   */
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
      if (!isExpanded) toggleFolder(node.path); else focus(rows[index + 1]);
    } else if (event.key === 'ArrowLeft') {
      if (node.isDirectory && isExpanded) toggleFolder(node.path);
      else focus(rows.slice(0, index).reverse().find(row => Number(row.getAttribute('aria-level')) < level + 1));
    } else if (event.key === 'Enter' || event.key === ' ') node.isDirectory ? toggleFolder(node.path) : onFileSelect(node.path);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, node: FileNode) => {
    if (!dragNode || dragNode.path === node.path) return;
    const rect = e.currentTarget.getBoundingClientRect();

    if (isSameParent(dragNode.path, node.path)) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';

      if (node.isDirectory) {
        const ratio = (e.clientY - rect.top) / rect.height;
        if (ratio > 0.25 && ratio < 0.75 && !isDescendant(dragNode.path, node.path)) {
          setDragSortTarget(null);
          setDragOverPath(node.path);
          return;
        }
      }

      const position = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      setDragSortTarget({ path: node.path, position });
      setDragOverPath(null);
      return;
    }

    if (node.isDirectory) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      setDragSortTarget(null);
      if (!isDescendant(dragNode.path, node.path)) {
        setDragOverPath(node.path);
      }
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>, node: FileNode, siblingNodes: FileNode[]) => {
    if (!dragNode) return;
    e.preventDefault();
    e.stopPropagation();
    setDragOverPath(null);
    setDragSortTarget(null);

    if (dragNode.path !== node.path && dragSortTarget?.path === node.path && isSameParent(dragNode.path, node.path)) {
      const position = dragSortTarget.position;
      await handleReorder(siblingNodes, dragNode, node, position);
    } else if (node.isDirectory && dragNode.path !== node.path && !isDescendant(dragNode.path, node.path)) {
      const sourcePath = dragNode.path;
      const result = await performMutation(() => window.electronAPI.moveFile(sourcePath, node.path, rootPath!));
      if (!result) return;
      if (result.success) {
        if (result.path) onRelocate(dragNode.path, result.path);
        if (rootPath) loadTree(rootPath);
      } else {
        showToast('error', `移动失败: ${result.error}`);
      }
    }
    setDragNode(null);
  };

  const renderTree = (nodes: FileNode[], level: number = 0, groupId?: string) => {
    const filteredNodes = filterNodes(nodes);

    return (
      <ul id={groupId} className="space-y-1" role={level === 0 ? 'tree' : 'group'} aria-label={level === 0 ? '项目文件树' : undefined}>
        {filteredNodes.map((node) => {
          const isExpanded = !!needle || expandedFolders.has(node.path);
          const isActive = activeFilePath === node.path;

          return (
            <li key={node.path} className="group" role="none">
              <div
                role="treeitem"
                aria-label={node.name}
                aria-level={level + 1}
                aria-expanded={node.isDirectory ? isExpanded : undefined}
                aria-owns={node.isDirectory && isExpanded ? `tree-group-${node.id}` : undefined}
                aria-selected={isActive}
                data-tree-path={node.path}
                tabIndex={node.path === treeFocusPath ? 0 : -1}
                onFocus={event => { if (event.target === event.currentTarget) setFocusedPath(node.path); }}
                onKeyDown={event => handleTreeKey(event, node, level, isExpanded)}
                className={`file-tree-row ${node.isDirectory ? 'is-folder' : 'is-file'} ${isActive ? 'is-active' : ''} ${dragOverPath === node.path && node.isDirectory ? 'is-drop-target' : ''}`}
                style={{
                  paddingLeft: `${level * 14 + 10}px`,
                  boxShadow: dragSortTarget?.path === node.path
                    ? dragSortTarget.position === 'before'
                      ? 'inset 0 2px 0 var(--aw-active-fg)'
                      : 'inset 0 -2px 0 var(--aw-active-fg)'
                    : undefined,
                  opacity: dragNode?.path === node.path ? 0.4 : undefined
                }}
                draggable={allowDrag}
                onDragStart={allowDrag ? (e) => {
                  setDragNode(node);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', node.path);
                } : undefined}
                onDragEnd={() => {
                  setDragNode(null);
                  setDragOverPath(null);
                  setDragSortTarget(null);
                }}
                onDragOver={allowDrag ? event => handleDragOver(event, node) : undefined}
                onDragLeave={() => {
                  if (dragSortTarget?.path === node.path) {
                    setDragSortTarget(null);
                  }
                  if (node.isDirectory && dragOverPath === node.path) {
                    setDragOverPath(null);
                  }
                }}
                onDrop={allowDrag ? event => void handleDrop(event, node, nodes) : undefined}
                onClick={() => node.isDirectory ? toggleFolder(node.path) : onFileSelect(node.path)}
                onContextMenu={bindContextMenu(node).onContextMenu}
              >
                {node.isDirectory ? (
                  <span className="file-tree-row-icon file-tree-row-icon--folder">{isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>
                ) : (
                  <File size={15} className="file-tree-row-icon" />
                )}
                <span className="file-tree-row-label">{node.isDirectory ? node.name : node.name.replace(/\.md$/i, '')}</span>
              </div>

              {node.isDirectory && isExpanded && node.children && (
                <div>{renderTree(node.children, level + 1, `tree-group-${node.id}`)}</div>
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  return renderTree(fileTree)
}
