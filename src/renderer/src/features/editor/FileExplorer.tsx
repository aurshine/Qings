import { workspaceLabels, type WorkspaceArea } from '../../../../shared/workspace-area'
import { Button, Input, IconButton, Select } from '../../components/ui/controls'
import React, { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from 'react';
import { FolderOpen, Plus, FolderPlus, Edit2, Trash2, Copy, ClipboardCopy, ExternalLink, Search, X, Save, FolderInput, ArrowUp, ArrowDown } from 'lucide-react';
import { FileNode } from '../../global';
import PromptDialog from '../../components/PromptDialog';
import ConfirmDialog from '../../components/ConfirmDialog';
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu';
import { Dialog } from '../../components/ui/Dialog';
import { useWorkspaceResources, refreshWorkspaceResources } from '../../hooks/workspace-resources';
import { useManuscriptSearch } from './useManuscriptSearch';
import { FileTree } from './FileTree';
import { canMoveTreeEntry, filterFileTree, findTreeSiblings, treeMoveDestinations, type TreePosition } from './file-tree-navigation';
import { showError, showToast } from '../../utils/toastManager';
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants';
import './file-explorer.css';

export interface ExplorerActions {
  createFile: () => void;
  openProject: () => Promise<void>;
}

interface FileExplorerProps {
  ref?: React.Ref<ExplorerActions>;
  onFileSelect: (path: string, line?: number) => void;
  onSaveAs: (path: string) => Promise<void>;
  activeFilePath?: string;
  area: WorkspaceArea;
  rootPath?: string | null;
  projectName?: string;
  onProjectNameChange?: (name: string) => Promise<boolean>;
  onRootPathChange?: (path: string) => Promise<boolean>;
  performMutation: <T>(operation: () => Promise<T>) => Promise<T | null>;
  onRelocate: (oldPath: string, newPath?: string) => void;
}

const FileExplorer: React.FC<FileExplorerProps> = ({ ref, onFileSelect, onSaveAs, activeFilePath, area, rootPath: propsRootPath, projectName, onProjectNameChange, onRootPathChange, performMutation, onRelocate }) => {
  const rootPath = propsRootPath ?? null;
  const workspaceRoot = '/' + area;
  const { tree: fileTree } = useWorkspaceResources(rootPath, area);
  const [focusedPath, setFocusedPath] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const filtering = Boolean(searchQuery.trim());
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const { searchResults, pending: searchPending, searchGroups, error: searchError, retry: retrySearch } = useManuscriptSearch(rootPath, searchQuery, area);
  const filtered = useMemo(() => filtering ? filterFileTree(fileTree, searchQuery, searchGroups, collapsed) : null,
    [fileTree, filtering, searchQuery, searchGroups, collapsed]);
  const visibleTree = filtered?.tree ?? fileTree;
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileScroll = useRef(0);
  const searchField = useRef<HTMLInputElement>(null);
  const menu = useContextMenu<FileNode>(rootPath);
  const contextNode = menu.menu?.target;

  const [dialog, setDialog] = useState<Omit<React.ComponentProps<typeof PromptDialog>, 'visible' | 'onCancel'> | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<FileNode | null>(null);
  const [moveNode, setMoveNode] = useState<FileNode | null>(null);
  const [destination, setDestination] = useState('');
  const arrangementInFlight = useRef(false);
  const [arranging, setArranging] = useState(false);
  const [revealed, setRevealed] = useState<{ path: string; focus: boolean } | null>(null);
  const lastRevealed = useRef<typeof revealed>(null);
  const moveSource = moveNode ?? contextNode;
  const destinations = moveSource ? treeMoveDestinations(fileTree, workspaceRoot, moveSource) : [];
  const contextSiblings = contextNode ? findTreeSiblings(fileTree, contextNode.path) : [];
  const contextIndex = contextSiblings.findIndex(node => node.path === contextNode?.path);

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = filtering ? 0 : fileScroll.current;
  }, [searchQuery]);
  useLayoutEffect(() => {
    if (filtering || !revealed || moveNode || lastRevealed.current === revealed) return;
    const row = scrollRef.current?.querySelector<HTMLElement>(`[data-tree-path="${CSS.escape(revealed.path)}"]`);
    if (!row?.getClientRects().length) return;
    lastRevealed.current = revealed;
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (revealed.focus) row.focus({ preventScroll: true });
  }, [filtering, revealed, moveNode]);
  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(() => setRevealed(null), 1600);
    return () => clearTimeout(timer);
  }, [revealed]);

  const treeRequest = useRef(0);
  useEffect(() => () => { treeRequest.current++; }, [rootPath]);
  const loadTree = useCallback(async (path: string) => {
    const request = ++treeRequest.current;
    setLoading(true);
    try {
      await refreshWorkspaceResources(path, area);
    } catch (err) {
      console.error('Failed to load file tree:', err);
      showToast('error', '加载文件列表失败');
    } finally {
      if (request === treeRequest.current) setLoading(false);
    }
  }, [area]);

  const handleOpenProject = async () => {
    if (!onRootPathChange) return;
    const path = await window.electronAPI.selectDirectory();
    if (path) await onRootPathChange(path);
  };

  const handleRenameProject = () => {
    if (!rootPath || !projectName || !onProjectNameChange) return;
    setDialog({
      title: '修改项目名',
      defaultValue: projectName,
      maxLength: TITLE_MAX_LENGTH,
      onConfirm: async (nextName) => {
        if (await onProjectNameChange(nextName)) setDialog(null);
      },
    });
  };

  const toggleFolder = (path: string) => {
    const update = filtering ? setCollapsed : setExpandedFolders;
    update(current => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  };

  const arrange = async (failure: string, operation: () => Promise<boolean>) => {
    if (arrangementInFlight.current) return false;
    arrangementInFlight.current = true;
    setArranging(true);
    try {
      return await operation();
    } catch (error) {
      showError(failure, error);
      return false;
    } finally {
      arrangementInFlight.current = false;
      setArranging(false);
    }
  };

  const moveEntry = (source: FileNode, target: string, focus = false) => {
    if (!rootPath || !canMoveTreeEntry(source, target)) return Promise.resolve(false);
    return arrange('移动失败', async () => {
      const result = await performMutation(() => window.electronAPI.moveFile(source.path, target, rootPath));
      if (!result) return false;
      if (!result.success) throw new Error(result.error);
      const path = result.path;
      if (path) {
        onRelocate(source.path, path);
        setExpandedFolders(current => {
          const next = new Set(Array.from(current, folder => folder === source.path || folder.startsWith(source.path + '/')
            ? path + folder.slice(source.path.length) : folder));
          for (let parent = target; parent.startsWith(workspaceRoot + '/'); parent = parent.slice(0, parent.lastIndexOf('/'))) next.add(parent);
          return next;
        });
        setFocusedPath(path);
      }
      await loadTree(rootPath);
      if (path) setRevealed({ path, focus });
      return true;
    });
  };

  const reorderEntry = (siblings: FileNode[], source: FileNode, target: FileNode, position: TreePosition, focus = false) => {
    if (!rootPath || source.path === target.path || source.parentId !== target.parentId) return;
    const from = siblings.findIndex(node => node.path === source.path);
    const near = siblings.findIndex(node => node.path === target.path);
    if (from < 0 || near < 0) return;
    const to = near + Number(position === 'after') - Number(from < near);
    if (from === to) return;
    void arrange('保存排序失败', async () => {
      const ids = siblings.map(node => node.id);
      const [id] = ids.splice(from, 1);
      ids.splice(to, 0, id);
      const result = await window.electronAPI.setFileTreeOrder(rootPath, source.parentId, ids);
      if (!result.success) throw new Error(result.error);
      await loadTree(rootPath);
      setFocusedPath(source.path);
      setRevealed({ path: source.path, focus });
      return true;
    });
  };

  const reorderFromMenu = (position: TreePosition) => {
    const target = contextSiblings[contextIndex + (position === 'before' ? -1 : 1)];
    if (contextNode && target) reorderEntry(contextSiblings, contextNode, target, position, true);
    menu.close();
  };

  const handleCreate = (parentPath: string, directory = false) => {
    const label = directory ? '文件夹' : '文件';
    setDialog({
      title: `新建${label}`, defaultValue: '', maxLength: TITLE_MAX_LENGTH,
      fileExtension: directory ? undefined : '.md',
      onConfirm: async value => {
        setDialog(null);
        const name = value.trim();
        if (!name) return;
        const result = directory
          ? await window.electronAPI.createDirectory(parentPath, name, rootPath!)
          : await window.electronAPI.createFile(parentPath, name.endsWith('.md') ? name : `${name}.md`, rootPath!);
        if (!result.success) { showError(`创建${label}失败`, result.error); return; }
        if (rootPath) void loadTree(rootPath);
        setExpandedFolders(current => new Set(current).add(parentPath));
        if (result.path) onFileSelect(result.path);
      },
    });
  };

  React.useImperativeHandle(ref, () => ({
    createFile: () => handleCreate(workspaceRoot),
    openProject: handleOpenProject,
  }));

  const handleRename = async () => {
    if (!contextNode || !rootPath) return;
    const node = contextNode;
    menu.close();

    const originalExt = node.isDirectory ? '' : '.md';
    const nameWithoutExt = node.isDirectory ? node.name : node.name.slice(0, -originalExt.length);

    setDialog({
      title: '重命名',
      defaultValue: nameWithoutExt,
      maxLength: TITLE_MAX_LENGTH,
      fileExtension: node.isDirectory ? undefined : '.md',
      onConfirm: async (newName) => {
        setDialog(null);
        if (newName && newName !== nameWithoutExt) {
          // 文件：拼回原后缀；文件夹：直接用新名称
          const name = newName.trim();
          const finalName = node.isDirectory ? name : (name.endsWith(originalExt) ? name : `${name}${originalExt}`);
          const result = await performMutation(() => window.electronAPI.rename(node.path, finalName, rootPath!));
          if (!result) return;
          if (result.success) {
            if (result.path) onRelocate(node.path, result.path);
            loadTree(rootPath);
          } else {
            showError('重命名失败', result.error);
          }
        }
      },
    });
  };

  const handleDelete = async () => {
    if (!contextNode || !rootPath) return;

    // 关闭右键菜单并显示确认弹窗
    menu.close();
    setConfirmDelete(contextNode);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const { path } = confirmDelete;
    setConfirmDelete(null);

    const result = await performMutation(() => window.electronAPI.delete(path, rootPath!));
    if (!result) return;
    if (result.success) {
      onRelocate(path);
      if (rootPath) loadTree(rootPath);
    } else {
      showError('删除失败', result.error);
    }
  };

  const handleDuplicate = async () => {
    if (!contextNode || !rootPath) return;
    const nodePath = contextNode.path;
    const result = await performMutation(() => window.electronAPI.duplicate(nodePath, rootPath!));
    if (!result) return;
    if (result.success) {
      loadTree(rootPath);
    } else {
      showError('创建副本失败', result.error);
    }
    menu.close();
  };

  const copyContextNodeText = async (text: string, successMessage: string) => {
    menu.close();
    try {
      await navigator.clipboard.writeText(text);
      showToast('info', successMessage);
    } catch (error) {
      console.error('Failed to copy file information:', error);
      showToast('error', '复制失败');
    }
  };

  const handleCopyName = async () => {
    if (!contextNode) return;
    await copyContextNodeText(contextNode.name, '名称已复制');
  };

  const handleCopyPath = async () => {
    if (!contextNode) return;
    await copyContextNodeText(contextNode.path, '资源路径已复制');
  };

  const handleCopyRelativePath = async () => {
    if (!contextNode || !rootPath) return;

    await copyContextNodeText(contextNode.path.slice(area.length + 2), '相对路径已复制');
  };

  const handleReveal = async () => {
    if (!contextNode) return;
    await window.electronAPI.revealInExplorer(contextNode.path, rootPath!);
    menu.close();
  };


  const projectTitle = rootPath ? projectName || rootPath.split(/[\\/]/).filter(Boolean).at(-1) : '项目文件';
  const changeSearchQuery = (value: string) => {
    if (!filtering) fileScroll.current = scrollRef.current?.scrollTop ?? 0;
    setSearchQuery(value);
    setCollapsed(new Set());
  };

  return (
    <div className="file-explorer flex flex-col h-full relative transition-colors duration-300">
      <header className="explorer-header">
        <div className="explorer-project-row">
          <div className="explorer-heading">
            <h2 className="truncate">{area === 'fiction' ? projectTitle : workspaceLabels[area]}</h2>
            {rootPath && onProjectNameChange && (
              <IconButton label="修改项目名" onClick={handleRenameProject} className="explorer-icon-button explorer-icon-button--quiet">
                <Edit2 size={14} />
              </IconButton>
            )}
          </div>
          {rootPath && onRootPathChange && <IconButton label="切换项目" onClick={handleOpenProject} className="explorer-icon-button">
            <FolderOpen size={14} />
          </IconButton>}
        </div>

        {rootPath && <div className="explorer-navigation-row">
          <div className="explorer-search">
            <Search size={15} aria-hidden="true" />
            <Input ref={searchField} value={searchQuery} onChange={event => changeSearchQuery(event.target.value)}
              aria-label={`搜索${workspaceLabels[area]}`} placeholder="搜索" onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Escape' && searchQuery) { event.preventDefault(); changeSearchQuery(''); }
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  scrollRef.current?.querySelector<HTMLElement>('[role="treeitem"]')?.focus();
                }
              }} />
            {searchQuery && <IconButton label="清空搜索" onClick={() => { changeSearchQuery(''); searchField.current?.focus(); }}><X size={13} /></IconButton>}
          </div>
          <div className="explorer-actions">
            <IconButton label="根目录新建文件" onClick={() => handleCreate(workspaceRoot)} className="explorer-icon-button">
              <Plus size={14} />
            </IconButton>
            <IconButton label="根目录新建文件夹" onClick={() => handleCreate(workspaceRoot, true)} className="explorer-icon-button">
              <FolderPlus size={14} />
            </IconButton>
          </div>
        </div>}
      </header>
      <div className="explorer-panel">
        <div ref={scrollRef} aria-busy={loading || arranging || searchPending} className="file-tree-scroll min-h-0 flex-1 overflow-y-auto group">
          {!rootPath ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
              <p className="text-sm aw-text-muted">尚未打开项目</p>
              {onRootPathChange && <Button variant="primary" onClick={handleOpenProject}>打开项目</Button>}
            </div>
          ) : <>
            {searchError && <div className="explorer-search-error">
              <p role="alert">{searchError}</p>
              <Button variant="secondary" onClick={() => { searchField.current?.focus({ preventScroll: true }); retrySearch(); }}>重试</Button>
            </div>}
            {searchPending && !visibleTree.length && <p className="explorer-search-notice" role="status">搜索中…</p>}
            {searchResults && !searchResults.complete && <p className="explorer-search-notice" role="status">部分正文未能检索。</p>}
            {visibleTree.length > 0 ? (
              <FileTree fileTree={visibleTree} activeFilePath={activeFilePath} revealedPath={revealed?.path} arranging={arranging || filtering}
                search={filtering ? { query: searchQuery, groups: searchGroups, pending: searchPending } : undefined}
                expandedFolders={filtered?.expanded ?? expandedFolders} toggleFolder={toggleFolder} focusedPath={focusedPath} setFocusedPath={setFocusedPath}
                onFileSelect={onFileSelect} onMove={(source, target) => void moveEntry(source, target)} onReorder={reorderEntry}
                bindContextMenu={menu.bind} />
            ) : (!filtering || searchResults?.complete) && <p className="py-10 text-center text-xs aw-text-muted" role="status">
              {filtering ? '没有匹配结果' : '暂无文件'}
            </p>}
          </>}
        </div>
      </div>
      <span className="sr-only" role="status">{revealed && `已更新「${revealed.path.split('/').at(-1)}」的位置`}</span>

      {/* 右键上下文菜单 */}
      {menu.menu && (
        <ContextMenu key={menu.menu.instanceId} x={menu.menu.x} y={menu.menu.y} title={contextNode?.name ?? ''} label="文件操作" onClose={menu.close}>
            {contextNode?.isDirectory && <>
              <Button onClick={() => { handleCreate(contextNode!.path); menu.close(); }}><Plus size={16} />新建文件</Button>
              <Button onClick={() => { handleCreate(contextNode!.path, true); menu.close(); }}><FolderPlus size={16} />新建文件夹</Button>
              <div role="separator" className="aw-menu-separator" />
            </>}
            <Button onClick={handleRename}>
              <Edit2 size={16} /> 重命名
            </Button>
            <Button onClick={handleDuplicate}>
              <Copy size={16} /> 创建副本
            </Button>
            {contextNode && !contextNode.isDirectory && <Button onClick={() => {
              menu.close();
              void onSaveAs(contextNode.path);
            }}>
              <Save size={16} /> 另存为…
            </Button>}
            <div role="separator" className="aw-menu-separator" />
            <Button disabled={arranging || !destinations.length} onClick={() => { if (contextNode) { setDestination(''); setMoveNode(contextNode); } }}>
              <FolderInput size={16} /> 移动到…
            </Button>
            <Button disabled={filtering || arranging || contextIndex <= 0} onClick={() => reorderFromMenu('before')}><ArrowUp size={16} /> 上移</Button>
            <Button disabled={filtering || arranging || contextIndex < 0 || contextIndex === contextSiblings.length - 1} onClick={() => reorderFromMenu('after')}><ArrowDown size={16} /> 下移</Button>
            <div role="separator" className="aw-menu-separator" />

            <Button onClick={handleCopyName}>
              <ClipboardCopy size={16} /> 复制名称
            </Button>
            <Button onClick={handleCopyPath}>
              <ClipboardCopy size={16} /> 复制路径
            </Button>
            <Button onClick={handleCopyRelativePath}>
              <ClipboardCopy size={16} /> 复制相对路径
            </Button>
            <Button
              onClick={handleReveal}
            >
              <ExternalLink size={16} /> 在资源管理器中显示
            </Button>
            <div role="separator" className="aw-menu-separator" />
            <Button onClick={handleDelete} className="aw-menu-danger">
              <Trash2 size={16} /> 删除
            </Button>
        </ContextMenu>
      )}

      <Dialog open={Boolean(moveNode)} title={moveNode ? `移动「${moveNode.name}」` : '移动到'}
        onClose={() => { if (!arrangementInFlight.current) setMoveNode(null); }}
        footer={<>
          <Button variant="secondary" disabled={arranging} onClick={() => setMoveNode(null)}>取消</Button>
          <Button variant="primary" disabled={arranging || !destinations.some(item => item.path === destination)} onClick={async () => {
            if (moveNode && await moveEntry(moveNode, destination, true)) setMoveNode(null);
          }}>{arranging ? '移动中…' : '移动'}</Button>
        </>}>
        <Select aria-label="目标目录" className="explorer-move-select" disabled={arranging} value={destination} onChange={event => setDestination(event.target.value)}>
          <option value="" disabled>选择目标目录</option>
          {destinations.map(item => <option key={item.path} value={item.path}>{item.label}</option>)}
        </Select>
      </Dialog>

      <PromptDialog
        {...dialog}
        visible={Boolean(dialog)}
        title={dialog?.title ?? ''}
        onConfirm={value => dialog?.onConfirm(value)}
        onCancel={() => setDialog(null)}
      />

      {/* 删除确认对话框 */}
      <ConfirmDialog
        visible={Boolean(confirmDelete)}
        title="永久删除"
        message={`确定要永久删除 ${confirmDelete?.isDirectory ? '文件夹及其中全部内容（包括未显示的文件）' : '文稿'} "${confirmDelete?.name ?? ''}" 吗？此操作不可恢复。`}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
};

export default FileExplorer;
