import type { Comparison, OpenComparison } from './features/editor/comparison';
import qingsLogo from './assets/qings-mark.png';
import React, { Suspense, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { MessageSquare, Settings, Files, ChevronLeft, ChevronRight, BookOpen, NotebookPen, Brain, SlidersHorizontal } from 'lucide-react';
import { Button, IconButton } from './components/ui/controls';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkbenchCompanion } from './components/WorkbenchCompanion';
import { ToastContainer } from './components/ToastNotification';
import { AppSettings, AppUpdateNotice, SettingsNavigation, type SettingsSectionId } from './features/settings';
import { BackstageReader, FileExplorer, WritingPreferencesPanel, WritingWorkspace, useManuscript, type DocumentJump } from './features/editor';
import { ChatDialog, ChatExplorer, useChatNavigation } from './features/chat';
import { SkillExplorer, SkillWorkspace, useSkillManagement } from './features/skills';
import { workspaceAreas, type WorkspaceArea } from '../../shared/workspace-area';
import { useStartupWindow } from './hooks/useStartupWindow';
import { useProjectAppearance } from './hooks/useProjectAppearance';
import { useAppTheme } from './hooks/useAppTheme';
import { ToastProvider, useToast } from './utils/toastManager';
import { useSelectedText } from './workbench/useSelectedText';
import { activateProject } from './workbench/project-lifecycle';
import { useWorkspaceClose } from './workbench/useWorkspaceClose';
import { WorkspaceCloseDialog } from './workbench/WorkspaceCloseDialog';
import { ModelCatalogProvider } from './modelProviders';
import './workbench.css';

type SidebarTab = 'project' | 'backstage' | 'skills' | 'memory' | 'chat';
type CompanionView = 'chat' | 'backstage' | 'type';

function ToastPortal() {
  const { toasts, dismissToast } = useToast();
  return <ToastContainer toasts={toasts} onDismiss={dismissToast} />;
}

function App() {
  const [rootPath, setRootPath] = useState<string | null>(null);
  const activeRoot = useRef(rootPath);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('project');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [visited, setVisited] = useState<WorkspaceArea[]>(['fiction']);
  const [jumpLine, setJumpLine] = useState<DocumentJump | null>(null);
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
  const { selectedTextContext, updateSelectedText, clearSelectedText } = useSelectedText();

  const { projectName, appSettings, settingsReadyRoot, bgImage, setBgImage, bgOpacity, bgMode, backgroundSaving, handleBackgroundChange, handleSettingsPatch, handleBgOpacityChange, handleBgModeChange, handleProjectNameChange } = useProjectAppearance(rootPath);
  useAppTheme(appSettings.themeId);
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
    { id: 'project', label: '文稿', icon: Files },
    { id: 'backstage', label: '幕后企划', icon: NotebookPen },
    { id: 'memory', label: '作品长期记忆', icon: Brain },
    { id: 'skills', label: 'Skill 管理', icon: BookOpen },
    { id: 'chat', label: '写作助手', icon: MessageSquare },
  ] as const;
  const isRailActive = (tab: SidebarTab) => !showAppSettings && sidebarTab === tab;

  const updateRoot = (path: string) => {
    if (activeRoot.current === path) return;
    activeRoot.current = path;
    setBgImage(null);
    clearSelectedText();
    setJumpLine(null);
    setRootPath(path);
    setCompanion('chat');
    chat.reset();
  };
  const manuscript = useManuscript(rootPath, updateRoot);
  const backstage = useManuscript(rootPath, updateRoot, 'backstage');
  const memory = useManuscript(rootPath, updateRoot, 'memory');
  const documents = { fiction: manuscript, backstage, memory };
  const activeArea = workspaceAreas.find(area => area === sidebarTab) ?? (sidebarTab === 'project' ? 'fiction' : null);
  const visibleArea = useRef<WorkspaceArea | null>(null);
  useLayoutEffect(() => { visibleArea.current = showAppSettings ? null : activeArea; }, [activeArea, showAppSettings]);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const openComparison: OpenComparison = async request => {
    const area = workspaceAreas.find(item => request.path.startsWith('/' + item + '/'));
    if (!area || !await documents[area].open(request.path) || !isCurrentProject()) return false;
    openSidebarTab(area === 'fiction' ? 'project' : area);
    setIsCompanionOpen(false);
    setComparison(request);
    return true;
  };
  const currentDocument = activeArea ? documents[activeArea] : manuscript;
  const closeConfirmation = useWorkspaceClose(
    () => manuscript.isTransitionBlocked() || Boolean(activeRoot.current && (backstage.isTransitionBlocked() || memory.isTransitionBlocked())),
    value => { manuscript.lock(value); backstage.lock(value); memory.lock(value); },
  );
  useEffect(() => {
    if (comparison && (!activeArea || currentDocument.activeFilePath !== comparison.path)) setComparison(null);
  }, [comparison, activeArea, currentDocument.activeFilePath]);
  useEffect(() => {
    setComparison(null);
    return window.electronAPI.onAiResourceChanged(event => {
      if (event.projectRef === rootPath && event.resourceId === 'turn-change-history') setComparison(null);
    });
  }, [rootPath]);
  useStartupWindow(manuscript.startupReady, rootPath, settingsReadyRoot);
  const { activeFilePath } = currentDocument;
  const titleContext = activeFilePath?.split(/[\\/]/).pop()?.replace(/\.md$/i, '') || projectName || '未打开作品';
  useEffect(() => { clearSelectedText(); }, [activeFilePath]);
  const handleFileSelect = async (path: string, area: WorkspaceArea, line?: number) => {
    if (!await documents[area].open(path) || activeRoot.current !== rootPath || visibleArea.current !== area) return;
    setJumpLine(line === undefined ? null : { action: 'jump', path, line, request: Date.now() });
    clearSelectedText();
    if (window.matchMedia('(max-width: 950px)').matches) setIsSidebarOpen(false);
  };
  const fullPageView = !showAppSettings && sidebarTab === 'chat';
  const manuscriptView = !showAppSettings && sidebarTab === 'project';
  const companionVisible = fullPageView || manuscriptView;
  const visibleView = fullPageView ? 'chat' : companion;

  return (
    <ToastProvider>
    <ModelCatalogProvider root={rootPath}>
    <div
      className="app-shell relative flex h-screen overflow-hidden transition-colors duration-300"
      data-background={bgImage ? 'true' : undefined}
      style={{ visibility: rootPath && settingsReadyRoot !== rootPath ? 'hidden' : 'visible' }}
    >
      {bgImage && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0"
            style={{
              backgroundImage: `url(${bgImage})`,
              backgroundSize: bgMode === 'tile' ? 'auto' : bgMode,
              backgroundRepeat: bgMode === 'tile' ? 'repeat' : 'no-repeat',
              backgroundPosition: 'center',
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1]"
            style={{ backgroundColor: 'var(--aw-bg)', opacity: 1 - bgOpacity }}
          />
        </>
      )}
      <div className="app-titlebar">
        <div className="app-titlebar-inner">
          <span className="app-titlebar-context" data-empty={activeFilePath || projectName ? undefined : 'true'}>{projectName && activeFilePath ? `${projectName} · ${titleContext}` : titleContext}</span>
        </div>
      </div>
      {/* 侧边导航 (最左侧窄条) */}
      <aside className="app-rail relative z-[2] flex w-12 flex-shrink-0 flex-col items-center justify-between" aria-label="工作区导航">
        <div className="app-rail-group">
          <div className="app-rail-brand" aria-hidden="true"><img src={qingsLogo} alt="" width={32} height={32} /></div>
          {railTabs.map(item => (
            <IconButton
              key={item.id}
              label={item.label}
              onClick={() => openSidebarTab(item.id)}
              aria-current={isRailActive(item.id) ? 'page' : undefined}
              className="app-rail-button aw-navigation-item"
            >
              <item.icon size={19} />
            </IconButton>
          ))}
        </div>

        <div className="app-rail-group">
          <Button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="app-rail-button aw-navigation-item"
            aria-label={isSidebarOpen ? '收起侧边栏' : '展开侧边栏'}
          >
            {isSidebarOpen ? <ChevronLeft size={19} /> : <ChevronRight size={19} />}
          </Button>
          <IconButton
            label="设置"
            onClick={() => { setShowAppSettings(true); setIsSidebarOpen(true); }}
            aria-current={showAppSettings ? 'page' : undefined}
            className="app-rail-button aw-navigation-item"
          >
            <Settings size={19} />
          </IconButton>
        </div>
      </aside>

      {/* 左栏收起时保留文件树状态。workbench.css 通过 hidden 将腾出的空间分配给右栏。 */}
      <aside
          hidden={!isSidebarOpen}
          className={`workbench-sidebar z-[2] border-r overflow-hidden flex flex-col flex-shrink-0 relative animate-in slide-in-from-left duration-200 ${showAppSettings ? 'aw-settings-nav' : ''}`}
        >
          {visited.map(area => <div key={area + (rootPath ?? '')} className="min-h-0 h-full" hidden={showAppSettings || area !== activeArea}>
            <FileExplorer area={area} rootPath={rootPath} activeFilePath={documents[area].activeFilePath ?? undefined}
              onFileSelect={(path, line) => void handleFileSelect(path, area, line)} onSaveAs={documents[area].saveAs}
              projectName={projectName} onProjectNameChange={area === 'fiction' ? handleProjectNameChange : undefined}
              onRootPathChange={area === 'fiction' ? manuscript.changeProject : undefined}
              performMutation={documents[area].performMutation} onRelocate={documents[area].relocate} />
          </div>)}
          {showAppSettings ? <SettingsNavigation activeSectionId={settingsSectionId} onSelect={setSettingsSectionId} />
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
            bgOpacity={bgOpacity}
            bgMode={bgMode}
            backgroundSaving={backgroundSaving}
            onBackgroundChange={handleBackgroundChange}
            onBgOpacityChange={handleBgOpacityChange}
            onBgModeChange={handleBgModeChange}
          />
        ) : sidebarTab === 'skills' ? (
          <SkillWorkspace key={skills.workspaceKey} {...skills.workspace} />
        ) : activeArea ? (
          <div className="workbench-writing"><ErrorBoundary><WritingWorkspace
            comparison={comparison} onCloseComparison={() => setComparison(null)} key={activeArea} area={activeArea} manuscript={currentDocument}
            rootPath={rootPath}
            bgImage={bgImage}
            selectedTextContext={selectedTextContext}
            onSelectedTextChange={context => {
              if (activeArea !== 'fiction') return;
              if (context) {
                updateSelectedText(context);
                if (!selectedTextContext || context.sequence !== selectedTextContext.sequence || context.sourcePath !== selectedTextContext.sourcePath) { setCompanion('chat'); setIsCompanionOpen(true); }
              }
              else clearSelectedText();
            }}
            jumpLine={jumpLine}
            companionOpen={manuscriptView && isCompanionOpen}
            onCompanionToggle={() => setIsCompanionOpen(open => !open)}
          /></ErrorBoundary></div>
        ) : null}
        </Suspense>
      </main>
      <WorkbenchCompanion value={visibleView} onChange={setCompanion} visible={companionVisible} fullPage={fullPageView} collapsed={manuscriptView && !isCompanionOpen} onCollapse={() => setIsCompanionOpen(false)} panels={[
        { id: 'chat', label: '写作助手', icon: <MessageSquare size={15} />, content: <Suspense fallback={<div role="status" className="p-4">正在加载助手…</div>}><ChatDialog onCompare={openComparison} key={rootPath} variant={fullPageView ? 'full' : 'sidebar'} rootPath={rootPath} appSettings={appSettings} onSettingsPatch={handleSettingsPatch} selectedTextContext={selectedTextContext} {...chat.dialog} /></Suspense> },
        { id: 'backstage', label: '幕后企划', icon: <NotebookPen size={15} />, content: rootPath && manuscriptView && isCompanionOpen && visibleView === 'backstage' ? <BackstageReader key={rootPath} rootPath={rootPath} /> : null },
        { id: 'type', label: '排版', icon: <SlidersHorizontal size={15} />, content: <WritingPreferencesPanel rootPath={rootPath} /> },
      ]} />
      <WorkspaceCloseDialog {...closeConfirmation} />
      <ToastPortal />
      <AppUpdateNotice onOpen={() => { setSettingsSectionId('about'); setShowAppSettings(true); }} />
    </div>
    </ModelCatalogProvider>
    </ToastProvider>
  );
}

export default App;
