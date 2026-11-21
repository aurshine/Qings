import qingsLogo from './assets/qings-mark.png';
import React, { Suspense, useState, useEffect, useRef } from 'react';
import { MessageSquare, Settings, Files, ChevronLeft, ChevronRight, BookOpen, GitBranch, Brain, SlidersHorizontal } from 'lucide-react';
import { Button, IconButton } from './components/ui/controls';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkbenchCompanion } from './components/WorkbenchCompanion';
import { ToastContainer } from './components/ToastNotification';
import { AppSettings, AppUpdateNotice, SettingsNavigation, type SettingsSectionId } from './features/settings';
import { FileExplorer, WritingPreferencesPanel, WritingWorkspace, useManuscript } from './features/editor';
import { ChatDialog, ChatExplorer, useChatNavigation } from './features/chat';
import { SkillExplorer, SkillWorkspace, useSkillManagement } from './features/skills';
import { PlotSketchExplorer, PlotSketchReader, PlotSketchWorkspace, usePlotNavigation } from './features/plot';
import { CreativeRulesWorkspace, MemoryExplorer, useCreativeMemory } from './features/creative-rules';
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

type SidebarTab = 'project' | 'plotSketches' | 'skills' | 'creativeRules' | 'chat';
type CompanionView = 'chat' | 'plot' | 'type';

function ToastPortal() {
  const { toasts, dismissToast } = useToast();
  return <ToastContainer toasts={toasts} onDismiss={dismissToast} />;
}

function App() {
  const [rootPath, setRootPath] = useState<string | null>(null);
  const activeRoot = useRef(rootPath);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('project');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [projectPanel, setProjectPanel] = useState<'files' | 'outline' | 'search'>('files');
  const [companion, setCompanion] = useState<CompanionView>('chat');
  const [isCompanionOpen, setIsCompanionOpen] = useState(false);
  const [plotLoaded, setPlotLoaded] = useState(false);
  useEffect(() => {
    const compact = window.matchMedia('(max-width: 950px)');
    const collapse = () => { if (compact.matches) setIsSidebarOpen(false); };
    collapse(); compact.addEventListener('change', collapse);
    return () => compact.removeEventListener('change', collapse);
  }, []);
  const [showAppSettings, setShowAppSettings] = useState(false);
  const memory = useCreativeMemory(!showAppSettings && sidebarTab === 'creativeRules' ? rootPath : null);
  const [settingsSectionId, setSettingsSectionId] = useState<SettingsSectionId>('appearance');
  const isCurrentProject = () => activeRoot.current === rootPath;
  const chat = useChatNavigation(rootPath);
  const plot = usePlotNavigation(rootPath, plotLoaded, isCurrentProject);
  const skills = useSkillManagement(rootPath, sidebarTab === 'skills' && !showAppSettings, isCurrentProject);
  const { selectedTextContext, updateSelectedText, clearSelectedText } = useSelectedText();

  const { projectName, appSettings, settingsReadyRoot, bgImage, setBgImage, bgOpacity, bgMode, backgroundSaving, handleBackgroundChange, handleSettingsPatch, handleBgOpacityChange, handleBgModeChange, handleProjectNameChange } = useProjectAppearance(rootPath);
  useAppTheme(appSettings.themeId);
  useEffect(() => { activateProject(rootPath); }, [rootPath]);

  const openSidebarTab = (tab: SidebarTab) => {
    setSidebarTab(tab);
    setIsSidebarOpen(true);
    setShowAppSettings(false);
    if (tab === 'plotSketches') setPlotLoaded(true);
  };
  const railTabs = [
    { id: 'project', label: '文稿', icon: Files },
    { id: 'plotSketches', label: '剧情草图', icon: GitBranch },
    { id: 'skills', label: 'Skill 管理', icon: BookOpen },
    { id: 'creativeRules', label: '作品长期记忆', icon: Brain },
    { id: 'chat', label: '写作助手', icon: MessageSquare },
  ] as const;
  const isRailActive = (tab: SidebarTab) => !showAppSettings && sidebarTab === tab && (tab === 'creativeRules' || isSidebarOpen);

  const handleCompanionChange = (view: CompanionView) => {
    setCompanion(view);
    if (view === 'plot') setPlotLoaded(true);
  };


  const updateRoot = (path: string) => {
    if (activeRoot.current === path) return;
    activeRoot.current = path;
    setBgImage(null);
    clearSelectedText();
    setRootPath(path);
    setCompanion('chat');
    chat.reset();
    plot.reset();
  };
  const manuscript = useManuscript(rootPath, updateRoot);
  const closeConfirmation = useWorkspaceClose(manuscript.isTransitionBlocked, manuscript.lock);
  useStartupWindow(manuscript.startupReady, rootPath, settingsReadyRoot);
  const { activeFilePath } = manuscript;
  const titleContext = activeFilePath?.split(/[\\/]/).pop()?.replace(/\.md$/i, '') || projectName || '未打开作品';
  useEffect(() => { clearSelectedText(); }, [activeFilePath]);
  const [jumpLine, setJumpLine] = useState<{ line: number; request: number } | null>(null);
  const handleFileSelect = async (path: string) => {
    if (await manuscript.open(path)) { clearSelectedText(); setSidebarTab('project'); setShowAppSettings(false); if (window.matchMedia('(max-width: 950px)').matches) setIsSidebarOpen(false); }
  };
  const fullPageView = !showAppSettings && (sidebarTab === 'chat' || sidebarTab === 'plotSketches');
  const manuscriptView = !showAppSettings && sidebarTab === 'project';
  const companionVisible = fullPageView || manuscriptView;
  const visibleView = fullPageView ? (sidebarTab === 'chat' ? 'chat' : 'plot') : companion;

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
              className="app-rail-button"
            >
              <item.icon size={19} />
            </IconButton>
          ))}
        </div>

        <div className="app-rail-group">
          <Button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="app-rail-button"
            aria-label={isSidebarOpen ? '收起侧边栏' : '展开侧边栏'}
          >
            {isSidebarOpen ? <ChevronLeft size={19} /> : <ChevronRight size={19} />}
          </Button>
          <IconButton
            label="设置"
            onClick={() => { setShowAppSettings(true); setIsSidebarOpen(true); }}
            aria-current={showAppSettings ? 'page' : undefined}
            className="app-rail-button"
          >
            <Settings size={19} />
          </IconButton>
        </div>
      </aside>

      {/* 侧边面板 (可折叠区域) */}
      {isSidebarOpen && (
        <aside
          className={`workbench-sidebar z-[2] border-r overflow-hidden flex flex-col flex-shrink-0 relative animate-in slide-in-from-left duration-200 ${showAppSettings ? 'aw-settings-nav' : ''}`}
        >
          {showAppSettings ? (
            <SettingsNavigation activeSectionId={settingsSectionId} onSelect={setSettingsSectionId} />
          ) : sidebarTab === 'project' ? (
            <FileExplorer key={rootPath}
              onFileSelect={handleFileSelect}
              onSaveAs={manuscript.saveAs}
              activeFilePath={activeFilePath || undefined}
              content={manuscript.content}
              panel={projectPanel}
              onPanelChange={setProjectPanel}
              onOutlineSelect={line => setJumpLine({ line, request: Date.now() })}
              rootPath={rootPath}
              projectName={projectName}
              onProjectNameChange={handleProjectNameChange}
              onRootPathChange={manuscript.changeProject}
              performMutation={manuscript.performMutation}
              onRelocate={manuscript.relocate}
              onSearchSelect={async (path, line) => { if (await manuscript.open(path)) setJumpLine({ line, request: Date.now() }); }}
            />
          ) : sidebarTab === 'plotSketches' ? (
            <PlotSketchExplorer key={rootPath} {...plot.explorer} />
          ) : sidebarTab === 'skills' ? (
            <SkillExplorer key={rootPath} {...skills.explorer} />
          ) : sidebarTab === 'creativeRules' ? (
            <MemoryExplorer rootPath={rootPath} memory={memory} />
          ) : (
            <ChatExplorer {...chat.explorer} />
          )}
        </aside>
      )}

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
        ) : sidebarTab === 'creativeRules' ? (
          <CreativeRulesWorkspace key={rootPath} rootPath={rootPath} memory={memory} bgImage={bgImage} />
        ) : sidebarTab === 'skills' ? (
          <SkillWorkspace key={skills.workspaceKey} {...skills.workspace} />
        ) : sidebarTab === 'project' ? (
          <div className="workbench-writing"><ErrorBoundary><WritingWorkspace
            manuscript={manuscript}
            rootPath={rootPath}
            bgImage={bgImage}
            selectedTextContext={selectedTextContext}
            onSelectedTextChange={context => {
              if (context) {
                updateSelectedText(context);
                if (!selectedTextContext || context.sequence !== selectedTextContext.sequence || context.sourcePath !== selectedTextContext.sourcePath) { handleCompanionChange('chat'); setIsCompanionOpen(true); }
              }
              else clearSelectedText();
            }}
            jumpLine={jumpLine}
            companionOpen={isCompanionOpen}
            onCompanionToggle={() => setIsCompanionOpen(open => !open)}
          /></ErrorBoundary></div>
        ) : null}
        </Suspense>
      </main>
      <WorkbenchCompanion value={visibleView} onChange={handleCompanionChange} visible={companionVisible} fullPage={fullPageView} collapsed={manuscriptView && !isCompanionOpen} onCollapse={() => setIsCompanionOpen(false)} panels={[
        { id: 'chat', label: '写作助手', icon: <MessageSquare size={15} />, content: <Suspense fallback={<div role="status" className="p-4">正在加载助手…</div>}><ChatDialog key={rootPath} variant={fullPageView ? 'full' : 'sidebar'} rootPath={rootPath} appSettings={appSettings} onSettingsPatch={handleSettingsPatch} selectedTextContext={selectedTextContext} activeFilePath={activeFilePath || undefined} {...chat.dialog} /></Suspense> },
        { id: 'plot', label: '剧情草图', icon: <GitBranch size={15} />, content: <>
          <div className={`companion-plot-reader h-full min-h-0 ${fullPageView ? 'hidden' : ''}`}>{plotLoaded && <PlotSketchReader key={rootPath} {...plot.reader} active={manuscriptView && isCompanionOpen && visibleView === 'plot'} />}</div>
          {plotLoaded && fullPageView && visibleView === 'plot' && <PlotSketchWorkspace key={rootPath} bgImage={bgImage} {...plot.workspace} />}
        </> },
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
