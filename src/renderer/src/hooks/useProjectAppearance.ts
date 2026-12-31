import { useEffect, useRef, useState } from 'react';
import { DEFAULTS } from '../constants';
import { loadProjectUIState, queueProjectUIState } from './project-ui-state';
import { showError, showToast } from '../utils/toastManager';
import { matchBackgroundTheme } from '../themes/matchBackgroundTheme';
import { centeredCrop, defaultBackground } from '../themes/appThemes';
import type { BackgroundPreferences } from '../../../shared/project-ui-state';

function readBackgroundFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject();
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function prepareBackgroundImage(dataUrl: string): Promise<void> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode().catch(() => {});
}

/** Project presentation and background assets. */
export function useProjectAppearance(rootPath: string | null) {
  const activeRoot = useRef(rootPath);
  activeRoot.current = rootPath;
  const backgroundRevision = useRef(0);
  const backgroundWrite = useRef<{ root: string } | null>(null);
  const themeMatch = useRef<AbortController | null>(null);
  const [backgroundSavingRoot, setBackgroundSavingRoot] = useState<string | null>(null);
  const [projectName, setProjectName] = useState('');
  const [bgImage, setBgImage] = useState<string | null>(null);
  const [background, setBackground] = useState(defaultBackground);

  const [themeId, setThemeId] = useState(DEFAULTS.themeId);
  const [settingsReadyRoot, setSettingsReadyRoot] = useState<string | null>(null);

  useEffect(() => {
    setSettingsReadyRoot(null);
    setBackground(defaultBackground);
    if (!rootPath) {
      setThemeId(DEFAULTS.themeId);
      return;
    }
    let active = true;
    void loadProjectUIState(rootPath).then(ui => {
      if (!active) return;
      const { themeId = DEFAULTS.themeId, ...preferences } = ui.appearance ?? {};
      setThemeId(themeId);
      setBackground({ ...defaultBackground, ...preferences });
      setSettingsReadyRoot(rootPath);
    }).catch(error => {
      if (!active) return;
      setThemeId(DEFAULTS.themeId);
      setSettingsReadyRoot(rootPath);
      showError('加载项目设置失败', error);
    });
    return () => { active = false; };
  }, [rootPath]);

  const patchBackground = (patch: Partial<BackgroundPreferences>) => {
    if (!rootPath || settingsReadyRoot !== rootPath) return;
    if (patch.followBackground === false) themeMatch.current?.abort();
    setBackground(previous => ({ ...previous, ...patch }));
    queueProjectUIState(rootPath, { appearance: patch });
  };

  const changeTheme = (themeId: string, matched = false) => {
    if (!matched) patchBackground({ followBackground: false });
    setThemeId(themeId);
    if (rootPath && settingsReadyRoot === rootPath) queueProjectUIState(rootPath, { appearance: { themeId } });
  };

  // 项目名和背景资产独立于界面配置。
  useEffect(() => {
    let active = true;
    if (!rootPath) {
      setBgImage(null);
      setProjectName('');
      return () => { active = false; };
    }
    setBgImage(null);
    setProjectName('');
    const revision = backgroundRevision.current;

    const loadProjectPresentation = async () => {
      try {
        // 加载背景图 (Base64)
        const bgBase64 = await window.electronAPI.readProjectBackground(rootPath);
        if (active && revision === backgroundRevision.current) setBgImage(bgBase64);

        const loadedProjectName = await window.electronAPI.getProjectName(rootPath!);
        if (active) setProjectName(loadedProjectName);
      } catch (err) {
        if (active) showError('加载项目名称或背景失败', err);
      }
    };

    void loadProjectPresentation();
    return () => {
      active = false;
      themeMatch.current?.abort();
      themeMatch.current = null;
      if (backgroundWrite.current?.root === rootPath) {
        backgroundWrite.current = null;
        setBackgroundSavingRoot(null);
      }
    };
  }, [rootPath]);

  const handleBackgroundChange = async (file: File | null) => {
    if (!rootPath || settingsReadyRoot !== rootPath || backgroundWrite.current?.root === rootPath) return;
    themeMatch.current?.abort();
    const match = file && background.followBackground ? new AbortController() : null;
    themeMatch.current = match;
    const write = { root: rootPath };
    backgroundWrite.current = write;
    setBackgroundSavingRoot(rootPath);
    const isCurrentWrite = () => activeRoot.current === rootPath && backgroundWrite.current === write;
    const saveError = file ? '保存背景图片失败' : '清除背景图片失败';
    let error = file ? '读取背景图片失败' : saveError;

    try {
      const dataUrl = file ? await readBackgroundFile(file) : null;
      if (!isCurrentWrite()) return;
      error = saveError;
      const result = dataUrl
        ? await window.electronAPI.writeProjectBackground(dataUrl, rootPath)
        : await window.electronAPI.clearProjectBackground(rootPath);
      if (!result.success) throw new Error(result.error || error);
      if (!isCurrentWrite()) return;
      backgroundRevision.current += 1;
      const [themeId] = await Promise.all([
        file && match ? matchBackgroundTheme(file, match.signal) : null,
        dataUrl && prepareBackgroundImage(dataUrl),
      ]);
      if (!isCurrentWrite()) return;
      if (themeId && match && !match.signal.aborted) changeTheme(themeId, true);
      patchBackground(centeredCrop);
      setBgImage(dataUrl);
    } catch {
      if (isCurrentWrite()) showError('更新项目背景失败', error);
    } finally {
      if (themeMatch.current === match) themeMatch.current = null;
      if (backgroundWrite.current === write) {
        backgroundWrite.current = null;
        setBackgroundSavingRoot(null);
      }
    }
  };

  const rematchBackground = async () => {
    if (!rootPath || settingsReadyRoot !== rootPath || !bgImage || backgroundWrite.current) return;
    themeMatch.current?.abort();
    const match = new AbortController();
    themeMatch.current = match;
    const themeId = await matchBackgroundTheme(bgImage, match.signal);
    if (themeMatch.current !== match || match.signal.aborted || activeRoot.current !== rootPath) return;
    themeMatch.current = null;
    if (themeId) changeTheme(themeId, true);
    else showToast('warning', '无法从背景图片提取配色');
  };

  const handleProjectNameChange = async (name: string): Promise<boolean> => {
    try {
      const savedName = await window.electronAPI.setProjectName(name, rootPath!);
      if (activeRoot.current !== rootPath) return true;
      setProjectName(savedName);
      showToast('info', '项目名已保存');
      return true;
    } catch (error) {
      showError('保存项目名失败', error);
      return false;
    }
  };

  const backgroundSaving = rootPath !== null && backgroundSavingRoot === rootPath;
  return { projectName, themeId, settingsReadyRoot, bgImage, setBgImage, background, backgroundSaving, rematchBackground, handleBackgroundChange, changeTheme, patchBackground, handleProjectNameChange };
}
