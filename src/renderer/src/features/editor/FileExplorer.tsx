import { Button, Input, IconButton } from '../../components/ui/controls'
import React, { useState, useEffect, useCallback, useRef, useMemo, useId } from 'react';
import { FolderOpen, File, ChevronRight, ChevronDown, Plus, FolderPlus, Edit2, Trash2, Copy, ClipboardCopy, ExternalLink, Search, ListTree, Check, X, Save } from 'lucide-react';
import { FileNode } from '../../global';
import PromptDialog from '../../components/PromptDialog';
import ConfirmDialog from '../../components/ConfirmDialog';
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu';
import { useWorkspaceResources, refreshWorkspaceResources } from '../../hooks/workspace-resources';
import { useManuscriptSearch } from './useManuscriptSearch';
import { FileTree } from './FileTree';
import { filterFileTree } from './file-tree-model';
import { showToast } from '../../utils/toastManager';
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants';
import { manuscriptOutline } from './markdown-writing';
import './file-explorer.css';

interface FileExplorerProps {
  onFileSelect: (path: string) => void;
  onSaveAs: (path: string) => Promise<void>;
  activeFilePath?: string;
  content: string;
  panel: 'files' | 'outline' | 'search';
  onPanelChange: (panel: 'files' | 'outline' | 'search') => void;
  onOutlineSelect: (line: number) => void;
  rootPath?: string | null;
  projectName?: string;
  onProjectNameChange?: (name: string) => Promise<boolean>;
  onRootPathChange?: (path: string) => Promise<boolean>;
  performMutation: <T>(operation: () => Promise<T>) => Promise<T | null>;
  onRelocate: (oldPath: string, newPath?: string) => void;
  onSearchSelect: (path: string, line: number) => void;
}

const FileExplorer: React.FC<FileExplorerProps> = ({ onFileSelect, onSaveAs, activeFilePath, content, panel, onPanelChange, onOutlineSelect, rootPath: propsRootPath, projectName, onProjectNameChange, onRootPathChange, performMutation, onRelocate, onSearchSelect }) => {
  const rootPath = propsRootPath ?? null;
  const { tree: fileTree } = useWorkspaceResources(rootPath);
  const [focusedPath, setFocusedPath] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [focusSearchOnOpen, setFocusSearchOnOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchContent, setSearchContent] = useState(false);
  const { searchResults, searching, searchGroups, collapsedSearchSources, setCollapsedSearchSources } = useManuscriptSearch(rootPath, panel === 'search' && searchContent, searchQuery);
  const outline = useMemo(() => panel === 'outline' ? manuscriptOutline(content) : [], [content, panel]);
  const [selectedHeading, setSelectedHeading] = useState<number | null>(null);
  const panelId = useId();
  const tabs = [{ id: 'files', label: '文件' }, { id: 'outline', label: '目录' }, { id: 'search', label: '搜索' }] as const;
  useEffect(() => { setSelectedHeading(null); }, [activeFilePath]);
  const menu = useContextMenu<FileNode>(rootPath);
  const contextNode = menu.menu?.target;

  const [dialog, setDialog] = useState<Omit<React.ComponentProps<typeof PromptDialog>, 'visible' | 'onCancel'> | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<FileNode | null>(null);

  const treeRequest = useRef(0);
  useEffect(() => () => { treeRequest.current++; }, [rootPath]);
  const loadTree = useCallback(async (path: string) => {
    const request = ++treeRequest.current;
    setLoading(true);
    try {
      await refreshWorkspaceResources(path);
    } catch (err) {
      console.error('Failed to load file tree:', err);
      showToast('error', '加载文件列表失败');
    } finally {
      if (request === treeRequest.current) setLoading(false);
    }
  }, []);

  const handleOpenFolder = async () => {
    const path = await window.electronAPI.selectDirectory();
    if (path) {
      await onRootPathChange?.(path);
    }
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
    const newExpanded = new Set(expandedFolders);
    if (newExpanded.has(path)) {
      newExpanded.delete(path);
    } else {
      newExpanded.add(path);
    }
    setExpandedFolders(newExpanded);
  };

  const handleCreate = (event: React.MouseEvent, parentPath: string, directory = false) => {
    event.stopPropagation();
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
        if (!result.success) { showToast('error', `创建${label}失败: ${result.error}`); return; }
        if (rootPath) void loadTree(rootPath);
        if (directory) setExpandedFolders(current => new Set(current).add(parentPath));
        else if (result.path) onFileSelect(result.path);
      },
    });
  };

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
            showToast('error', `重命名失败: ${result.error}`);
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
      showToast('error', result.error || '删除失败');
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
      showToast('error', result.error || '创建副本失败');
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

    await copyContextNodeText(contextNode.path.slice('/fiction/'.length), '相对路径已复制');
  };

  const handleReveal = async () => {
    if (!contextNode) return;
    await window.electronAPI.revealInExplorer(contextNode.path, rootPath!);
    menu.close();
  };


  const needle = panel === 'search' ? searchQuery.trim().toLocaleLowerCase() : '';
  const selectPanel = (next: FileExplorerProps['panel'], focusSearch: boolean) => {
    setFocusSearchOnOpen(focusSearch);
    onPanelChange(next);
  };

  return (
    <div className="file-explorer flex flex-col h-full relative transition-colors duration-300">
      <header className="explorer-header">
        <div className="explorer-project-row">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1">
              <h2 className="truncate">{rootPath ? projectName || rootPath.replace(/\\/g, '/').split('/').filter(Boolean).pop() : '项目文件'}</h2>
              {rootPath && onProjectNameChange && (
                <IconButton label="修改项目名" onClick={handleRenameProject} className="explorer-icon-button explorer-icon-button--quiet">
                  <Edit2 size={14} />
                </IconButton>
              )}
            </div>
            {!rootPath && <div className="mt-0.5 truncate text-xs aw-text-muted">尚未打开项目</div>}
          </div>
          <IconButton label="打开文件夹" onClick={handleOpenFolder} className="explorer-icon-button">
            <FolderOpen size={14} />
          </IconButton>
        </div>

        <div className="explorer-navigation-row">
          <nav className="explorer-tabs" role="tablist" aria-label="项目导航">
            {tabs.map((tab, index) => <Button key={tab.id} id={`${panelId}-${tab.id}`} role="tab" aria-selected={panel === tab.id} aria-controls={`${panelId}-content`} tabIndex={panel === tab.id ? 0 : -1} onClick={() => selectPanel(tab.id, true)} onKeyDown={event => {
              const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
              if (next === null || event.nativeEvent.isComposing) return;
              event.preventDefault();
              selectPanel(tabs[next].id, false);
              document.getElementById(`${panelId}-${tabs[next].id}`)?.focus();
            }}>{tab.label}</Button>)}
          </nav>
          {rootPath && panel === 'files' && <div className="explorer-actions">
            <IconButton label="根目录新建文件" onClick={event => handleCreate(event, '/fiction')} className="explorer-icon-button explorer-create-button">
              <Plus size={14} />
            </IconButton>
            <IconButton label="根目录新建文件夹" onClick={event => handleCreate(event, '/fiction', true)} className="explorer-icon-button">
              <FolderPlus size={14} />
            </IconButton>
          </div>}
        </div>
      </header>
      {rootPath && panel === 'search' && <div className="explorer-search">
        <label className="explorer-search-field">
          <Search size={15} aria-hidden="true" />
          <Input autoFocus={focusSearchOnOpen} value={searchQuery} onChange={event => setSearchQuery(event.target.value)} aria-label="搜索文稿" placeholder={searchContent ? '搜索所有文稿正文' : '搜索文稿名称'} />
          {searchQuery && <IconButton label="清空搜索" type="button" onClick={() => setSearchQuery('')} aria-label="清空搜索"><X size={13} /></IconButton>}
        </label>
        <label className="explorer-search-option">
          <Input type="checkbox" checked={searchContent} onChange={event => setSearchContent(event.target.checked)} />
          <span className="explorer-checkbox" aria-hidden="true">{searchContent && <Check size={12} strokeWidth={3} />}</span>
          <span>搜索正文</span><span className="explorer-option-hint">{searchContent ? '按原文匹配' : '按文件名'}</span>
        </label>
      </div>}
      {/* 文件树区域 */}
      <div id={`${panelId}-content`} role="tabpanel" aria-labelledby={`${panelId}-${panel}`} aria-busy={panel === 'files' && loading} className="file-tree-scroll min-h-0 flex-1 overflow-y-auto group">
        {panel === 'outline' ? <div className="explorer-outline">
          <div className="explorer-outline-title"><ListTree size={14} /><span>{activeFilePath?.split(/[\\/]/).pop()?.replace(/\.md$/i, '') || '未命名文稿'}</span><span>{outline.length}</span></div>
          {outline.length ? outline.map(item => <Button type="button" key={item.line} aria-current={selectedHeading === item.line ? 'location' : undefined} style={{ paddingLeft: 12 + (item.level - 1) * 12 }} onClick={() => { setSelectedHeading(item.line); onOutlineSelect(item.line); }}><span className="explorer-heading-marker" /><span>{item.title}</span></Button>) : <p className="explorer-empty">使用 # 标题划分章节，目录会自动出现在这里。</p>}
        </div> : !rootPath ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-4">
            <FolderOpen size={44} className="opacity-25 mb-4" />
            <p className="text-sm aw-text-muted mb-4">尚未打开任何项目文件夹</p>
            <Button variant="primary" onClick={handleOpenFolder}>
              打开文件夹
            </Button>
          </div>
        ) : panel === 'search' && !searchQuery.trim() ? <p className="explorer-empty">{searchContent ? '输入关键词，搜索项目中的文稿正文。' : '输入文件名，快速找到文稿。'}</p> : panel === 'search' && searchContent && searchQuery.trim() ? (
          <div className="explorer-search-results">
            {searching ? <p className="p-3 text-xs" role="status">搜索中…</p> : <>
              {searchResults && !searchResults.complete && <p className="explorer-search-notice" role="status">部分正文或匹配未完全覆盖，以下为已检索到的结果。</p>}
              {searchGroups.length ? searchGroups.map(([sourcePath, matches]) => (
                <section className="explorer-search-source" key={sourcePath} aria-label={sourcePath}>
                  <Button className="explorer-search-source-title" aria-expanded={!collapsedSearchSources.has(sourcePath)} aria-controls={`${panelId}-search-${encodeURIComponent(sourcePath)}`} onClick={() => setCollapsedSearchSources(previous => {
                    const next = new Set(previous);
                    if (next.has(sourcePath)) next.delete(sourcePath);
                    else next.add(sourcePath);
                    return next;
                  })}>
                    {collapsedSearchSources.has(sourcePath) ? <ChevronRight size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
                    <File size={13} aria-hidden="true" /><span>{sourcePath.slice('/fiction/'.length)}</span><span>{matches.length}</span>
                  </Button>
                  <div id={`${panelId}-search-${encodeURIComponent(sourcePath)}`} hidden={collapsedSearchSources.has(sourcePath)}>
                    {matches.map((result, index) => <Button className="aw-list-item explorer-search-hit" key={result.line + ':' + index} onClick={() => onSearchSelect(result.path, result.line)}><span className="explorer-search-hit-line">第 {result.line} 行</span><span className="explorer-search-hit-preview">{result.text}</span></Button>)}
                  </div>
                </section>
              )) : <p className="p-3 text-xs">没有匹配的正文</p>}
            </>}
          </div>
        ) : filterFileTree(fileTree, needle).length === 0 ? (
          <div className="py-10 text-center text-xs aw-text-muted">没有匹配的文件</div>
        ) : (
          <FileTree key={panel} fileTree={fileTree} rootPath={rootPath} activeFilePath={activeFilePath} expandedFolders={expandedFolders} toggleFolder={toggleFolder} focusedPath={focusedPath} setFocusedPath={setFocusedPath} needle={needle} allowDrag={panel === 'files'} onFileSelect={onFileSelect} loadTree={loadTree} performMutation={performMutation} onRelocate={onRelocate} bindContextMenu={menu.bind} />
        )}
      </div>

      {/* 右键上下文菜单 */}
      {menu.menu && (
        <ContextMenu key={menu.menu.instanceId} x={menu.menu.x} y={menu.menu.y} title={contextNode?.name ?? ''} label="文件操作" onClose={menu.close}>
            {contextNode?.isDirectory && <>
              <Button onClick={event => { void handleCreate(event, contextNode!.path); menu.close(); }}><Plus size={16} />新建文件</Button>
              <Button onClick={event => { void handleCreate(event, contextNode!.path, true); menu.close(); }}><FolderPlus size={16} />新建文件夹</Button>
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
