import { ProjectLinkContext } from './components/ProjectLink';
import { settleEditorInputs } from './hooks/editor-input';
import { ComparisonContext } from './workbench/comparison';
import type { EditorView } from '@codemirror/view';
import qingsLogo from './assets/qings-mark.png';
import React, { Suspense, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { MessageSquareText, MessageSquare, Settings, LibraryBig, BookOpen, NotebookPen, Brain } from 'lucide-react';
import { IconButton } from './components/ui/controls';
import { Landscape } from './components/Landscape';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkbenchCompanion } from './components/WorkbenchCompanion';
import { ToastContainer } from './components/ToastNotification';
import { AppSettings, AppUpdateButton, SettingsNavigation, type SettingsSectionId } from './features/settings';
import { AnnotationPanel, useAnnotations, BackstagePanel, type ExplorerActions, FileExplorer, WritingWorkspace, useManuscript, type DocumentJump } from './features/editor';
import { ChatDialog, ChatExplorer, useChatNavigation } from './features/chat';
import { SkillExplorer, SkillWorkspace, useSkillManagement } from './features/skills';
import { workspaceAreas, type WorkspaceArea } from '../../shared/workspace-area';
import { useStartupWindow } from './hooks/useStartupWindow';
import { DEFAULTS } from './constants';
import { useProjectAISettings } from './hooks/useProjectAISettings';
import { useProjectAppearance } from './hooks/useProjectAppearance';
import { backgroundStyle, glassVariables } from './themes/appThemes';
import { useAppTheme } from './hooks/useAppTheme';
import { ToastProvider, useToast, showError, showToast } from './utils/toastManager';
import { activateProject } from './workbench/project-lifecycle';
import { useWorkspaceClose } from './workbench/useWorkspaceClose';
import { WorkspaceCloseDialog } from './workbench/WorkspaceCloseDialog';
import { ModelCatalogProvider } from './modelProviders';
import './workbench.css';

type SidebarTab = 'project' | 'backstage' | 'skills' | 'memory' | 'chat';
type CompanionView = 'annotations' | 'chat' | 'backstage';

function ToastPortal() {
  const { toasts, dismissToast } = useToast();
  return <ToastContainer toasts={toasts} onDismiss={dismissToast} />;
}

function App() {
  const [rootPath, setRootPath] = useState<string | null>(null);
  const activeRoot = useRef(rootPath);
  useEffect(() => window.electronAPI.onMemoryError(({ projectPath, message }) => {
    if (projectPath === activeRoot.current) showError('后台记忆更新失败', message);
  }), []);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('project');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const explorer = useRef<ExplorerActions>(null);
  const [visited, setVisited] = useState<WorkspaceArea[]>(['fiction']);
  const [jumpLine, setJumpLine] = useState<DocumentJump | null>(null);
  const [annotationBatch, setAnnotationBatch] = useState<string[]>([]);
  const [companion, setCompanion] = useState<CompanionView>('chat');
  const [isCompanionOpen, setIsCompanionOpen] = useState(false);
  useEffect(() => {
    const compact = window.matchMedia('(max-width: 950px)');
    const collapse = () => { if (compact.matches) setIsSidebarOpen(false); };
    collapse(); compact.addEventListener('change', collapse);
    return () => compact.removeEventListener('change', collapse);
  }, []);
  const [showAppSettings, setShowAppSettings] = useState(false);
  const [settingsSectionId, setSettingsSectionId] = useState<SettingsSectionId>('appearance');
  const isCurrentProject = () => activeRoot.current === rootPath;
  const chat = useChatNavigation(rootPath);
  const skills = useSkillManagement(rootPath, sidebarTab === 'skills' && !showAppSettings, isCurrentProject);

  const { projectName, themeId, settingsReadyRoot: appearanceRoot, bgImage, setBgImage, background, backgroundSaving, rematchBackground, handleBackgroundChange, changeTheme, patchBackground, handleProjectNameChange } = useProjectAppearance(rootPath);
  const { settings, readyRoot, patchAISettings, refreshSelection } = useProjectAISettings(rootPath);
  const settingsReadyRoot = readyRoot === appearanceRoot ? readyRoot : null;
  const appSettings = React.useMemo(() => ({ ...DEFAULTS, ...settings, themeId }), [settings, themeId]);
  const handleSettingsPatch = ({ themeId, ...patch }: Partial<typeof appSettings>) => {
    if (themeId !== undefined) changeTheme(themeId);
    void patchAISettings(patch);
  };
  useAppTheme(themeId);
  useEffect(() => { activateProject(rootPath); }, [rootPath]);

  const openSidebarTab = (tab: SidebarTab) => {
    setJumpLine(null);
    setSidebarTab(tab);
    setIsSidebarOpen(true);
    setShowAppSettings(false);
    const area = tab === 'project' ? 'fiction' : tab;
    if (area === 'fiction' || area === 'memory' || area === 'backstage') setVisited(previous => previous.includes(area) ? previous : [...previous, area]);
  };
  const railTabs = [
    { id: 'project', label: '文稿', short: '文稿', icon: LibraryBig },
    { id: 'backstage', label: '幕后企划', short: '企划', icon: NotebookPen },
    { id: 'memory', label: '作品长期记忆', short: '记忆', icon: Brain },
    { id: 'skills', label: 'Skill 管理', short: '技能', icon: BookOpen },
    { id: 'chat', label: '写作助手', short: '助手', icon: MessageSquare },
  ] as const;
  const currentTab = showAppSettings ? 'settings' : sidebarTab;
  const railButtonProps = (tab: SidebarTab | 'settings') => ({
    className: 'app-rail-button aw-navigation-item',
    'aria-current': currentTab === tab ? 'page' as const : undefined,
    'aria-expanded': currentTab === tab && isSidebarOpen,
    onClick: () => {
      if (currentTab === tab) setIsSidebarOpen(open => !open);
      else if (tab === 'settings') {
        setShowAppSettings(true);
        setIsSidebarOpen(true);
      } else openSidebarTab(tab);
    },
  });

  const updateRoot = (path: string) => {
    if (activeRoot.current === path) return;
    activeRoot.current = path;
    setBgImage(null);
    setJumpLine(null);
    setAnnotationBatch([]);
    setRootPath(path);
    setCompanion('chat');
    chat.reset();
  };
  const manuscript = useManuscript(rootPath, updateRoot);
  const notes = useAnnotations(rootPath, manuscript.activeFilePath, manuscript.content, () => {
    setCompanion('annotations');
    setIsCompanionOpen(true);
  });
  const attachedNotes = React.useMemo(() => {
    const byId = new Map(notes.items.map(item => [item.id, item]));
    return annotationBatch.flatMap(id => byId.get(id) ?? []);
  }, [notes.items, annotationBatch]);
  const backstage = useManuscript(rootPath, updateRoot, 'backstage');
  const memory = useManuscript(rootPath, updateRoot, 'memory');
  const documents = { fiction: manuscript, backstage, memory };
  const activeArea = workspaceAreas.find(area => area === sidebarTab) ?? (sidebarTab === 'project' ? 'fiction' : null);
  const visibleArea = useRef<WorkspaceArea | null>(null);
  useLayoutEffect(() => { visibleArea.current = showAppSettings ? null : activeArea; }, [activeArea, showAppSettings]);
  const editorView = useRef<EditorView | null>(null);
  const comparison = {
    async open(path: string) {
      const area = workspaceAreas.find(item => path.startsWith('/' + item + '/'));
      return !!area && await documents[area].open(path) && isCurrentProject();
    },
    draft(path: string) {
      const area = workspaceAreas.find(item => path.startsWith('/' + item + '/'));
      if (!area || documents[area].activeFilePath !== path) return;
      const doc = documents[area];
      return {
        content: doc.content, busy: doc.busy, conflict: !!doc.conflict, status: doc.status,
        view: area === activeArea ? editorView : undefined, change: doc.change,
        setComposing: doc.setComposing, flush: doc.flush,
      };
    },
  };
  const currentDocument = activeArea ? documents[activeArea] : manuscript;
  const closeConfirmation = useWorkspaceClose(
    () => manuscript.isTransitionBlocked() || Boolean(activeRoot.current && (backstage.isTransitionBlocked() || memory.isTransitionBlocked())),
    value => { manuscript.lock(value); backstage.lock(value); memory.lock(value); },
  );
  useStartupWindow(manuscript.startupReady, rootPath, settingsReadyRoot);
  const { activeFilePath } = currentDocument;
  const titleContext = activeFilePath?.split(/[\\/]/).pop()?.replace(/\.md$/i, '') || projectName || '未打开作品';
  const openProjectFile = async (path: string, line?: number, treeArea?: WorkspaceArea) => {
    if (!rootPath) return showToast('warning', '请先打开作品');
    const area = workspaceAreas.find(item => path.startsWith('/' + item + '/'));
    if (treeArea && treeArea !== area) return;
    const jump: DocumentJump | null = line === undefined ? null : { action: 'jump', path, line, request: Date.now() };
    try {
      if (!treeArea) await settleEditorInputs();
      if (!isCurrentProject()) return;
      if (area) {
        if (!await documents[area].open(path) || !isCurrentProject()) return;
        if (treeArea && visibleArea.current !== treeArea) return;
        if (visibleArea.current !== area) openSidebarTab(area === 'fiction' ? 'project' : area);
        setJumpLine(jump);
      } else if (path.startsWith('/skill/')) {
        const opened = await skills.open(path, jump ?? undefined);
        if (!isCurrentProject()) return;
        if (!opened) return showToast('error', '无法打开 Skill 文件 ' + path);
        openSidebarTab('skills');
      }
      if (window.matchMedia('(max-width: 950px)').matches) setIsSidebarOpen(false);
    } catch (error) {
      showError('无法打开文件 ' + path, error);
    }
  };
  const fullPageView = !showAppSettings && sidebarTab === 'chat';
  const manuscriptView = !showAppSettings && sidebarTab === 'project';
  const companionVisible = fullPageView || manuscriptView;
  const visibleView = fullPageView ? 'chat' : companion;

  return (
    <ToastProvider>
    <ProjectLinkContext.Provider value={openProjectFile}>
    <ModelCatalogProvider root={rootPath} onRefresh={refreshSelection}>
    <div
      className="app-shell relative flex h-screen overflow-hidden transition-colors duration-300"
      data-background={bgImage ? 'true' : undefined}
      style={{ ...(bgImage && glassVariables(background)), visibility: rootPath && settingsReadyRoot !== rootPath ? 'hidden' : 'visible' }}
    >
      {bgImage && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0"
        style={backgroundStyle(bgImage, background)} />}
      <div className="app-titlebar">
        <div className="app-titlebar-inner">
          <img src={qingsLogo} alt="" width={20} height={20} />
          <strong>Qings</strong>
          <span className="app-titlebar-context">{projectName && activeFilePath ? `${projectName} · ${titleContext}` : titleContext}</span>
        </div>
      </div>
      {/* 侧边导航 (最左侧窄条) */}
      <aside className="app-rail relative z-[2] flex flex-shrink-0 flex-col items-center justify-between" aria-label="工作区导航">
        <div className="app-rail-group">
          {railTabs.map(item => (
            <IconButton key={item.id} label={item.label} {...railButtonProps(item.id)}>
              <item.icon size={19} /><span>{item.short}</span>
            </IconButton>
          ))}
        </div>

        <div className="app-rail-group">
          <AppUpdateButton />
          <IconButton label="设置" {...railButtonProps('settings')}>
            <Settings size={19} /><span>设置</span>
          </IconButton>
        </div>
      </aside>

      {isSidebarOpen && <button className="workbench-sidebar-scrim" aria-label="关闭导航浮层" onClick={() => setIsSidebarOpen(false)} />}
      {/* 左栏收起时保留文件树状态。workbench.css 通过 hidden 将腾出的空间分配给右栏。 */}
      <aside
          hidden={!isSidebarOpen}
          className={`workbench-sidebar z-[2] overflow-hidden flex flex-col flex-shrink-0 relative ${showAppSettings ? 'aw-settings-nav' : ''}`}
        >
          {!bgImage && !showAppSettings && activeArea && activeFilePath && <Landscape />}
          {visited.map(area => <div key={area + (rootPath ?? '')} className="min-h-0 h-full" hidden={showAppSettings || area !== activeArea}>
            <FileExplorer ref={area === activeArea ? explorer : undefined} area={area} rootPath={rootPath} activeFilePath={documents[area].activeFilePath ?? undefined}
              onFileSelect={(path, line) => void openProjectFile(path, line, area)} onSaveAs={documents[area].saveAs}
              projectName={projectName} onProjectNameChange={area === 'fiction' ? handleProjectNameChange : undefined}
              onRootPathChange={area === 'fiction' ? manuscript.changeProject : undefined}
              performMutation={documents[area].performMutation} onRelocate={documents[area].relocate} />
          </div>)}
          {showAppSettings ? <SettingsNavigation activeSectionId={settingsSectionId} onSelect={id => {
            setSettingsSectionId(id);
            if (window.matchMedia('(max-width: 950px)').matches) setIsSidebarOpen(false);
          }} />
            : sidebarTab === 'skills' ? <SkillExplorer key={rootPath} {...skills.explorer} /> : sidebarTab === 'chat' && (
            <ChatExplorer {...chat.explorer} />
          )}
      </aside>

      {/* 主区域 */}
      <main className={`workbench-main z-[2] flex-1 flex flex-col relative min-w-0 transition-colors duration-300 ${fullPageView ? 'hidden' : ''}`}>
        <Suspense fallback={<div role="status" className="p-4">正在加载工作区…</div>}>
        {showAppSettings ? (
          <AppSettings key={rootPath}
            activeSectionId={settingsSectionId}
            settings={appSettings}
            onPatch={handleSettingsPatch}
            rootPath={rootPath}
            bgImage={bgImage}
            background={background}
            backgroundSaving={backgroundSaving}
            onRematch={rematchBackground}
            onBackgroundChange={handleBackgroundChange}
            onBackgroundPatch={patchBackground}
          />
        ) : sidebarTab === 'skills' ? (
          <SkillWorkspace key={skills.workspaceKey} {...skills.workspace} />
        ) : activeArea ? (
          <div className="workbench-writing"><ErrorBoundary><WritingWorkspace
            notes={activeArea === 'fiction' ? notes : undefined}
            currentView={editorView} key={activeArea} area={activeArea} manuscript={currentDocument}
            rootPath={rootPath}
            bgImage={bgImage}
            jumpLine={jumpLine}
            onStartWriting={() => rootPath ? explorer.current?.createFile() : void explorer.current?.openProject()}
            companionOpen={manuscriptView && isCompanionOpen}
            onCompanionToggle={() => setIsCompanionOpen(open => !open)}
          /></ErrorBoundary></div>
        ) : null}
        </Suspense>
      </main>
      <ComparisonContext.Provider value={comparison}>
      <WorkbenchCompanion value={visibleView} onChange={setCompanion} visible={companionVisible} fullPage={fullPageView} collapsed={manuscriptView && !isCompanionOpen} onCollapse={() => setIsCompanionOpen(false)} panels={[
        { id: 'chat', label: '写作助手', icon: <MessageSquare size={15} />, content: <Suspense fallback={<div role="status" className="p-4">正在加载助手…</div>}><ChatDialog annotationBatch={attachedNotes} onAnnotationBatchChange={setAnnotationBatch} key={rootPath} variant={fullPageView ? 'full' : 'sidebar'} rootPath={rootPath} appSettings={appSettings} onSettingsPatch={handleSettingsPatch} {...chat.dialog} /></Suspense> },
        { id: 'annotations', label: '批注', icon: <MessageSquareText size={15} />, content: rootPath && <AnnotationPanel open={manuscriptView && isCompanionOpen && visibleView === 'annotations'} key={rootPath} notes={notes} path={manuscript.activeFilePath}
          onJump={async item => {
            if (!await manuscript.open(item.path) || !isCurrentProject()) return;
            setJumpLine({ action: 'jump', path: item.path, line: item.line, annotationId: item.id, request: Date.now() });
          }}
          onAttach={items => {
            setAnnotationBatch(previous => Array.from(new Set([...previous, ...items.map(item => item.id)])));
            setCompanion('chat');
          }} /> },
        { id: 'backstage', label: '幕后企划', icon: <NotebookPen size={15} />, content: rootPath && <BackstagePanel key={rootPath} rootPath={rootPath} doc={backstage} active={manuscriptView && isCompanionOpen && visibleView === 'backstage'} /> },
      ]} />
      </ComparisonContext.Provider>
      <WorkspaceCloseDialog {...closeConfirmation} />
      <ToastPortal />
    </div>
    </ModelCatalogProvider>
    </ProjectLinkContext.Provider>
    </ToastProvider>
  );
}

export default App;
