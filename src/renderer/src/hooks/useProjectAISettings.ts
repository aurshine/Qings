import { useEffect, useRef, useState } from 'react';
import type { AISettingsState } from '../../../shared/ai-settings';
import { showError } from '../utils/toastManager';

export function useProjectAISettings(root: string | null) {
  const [settings, setSettings] = useState<AISettingsState>({});
  const [readyRoot, setReadyRoot] = useState<string | null>(null);
  const revision = useRef(0);
  const activeRoot = useRef(root);
  activeRoot.current = root;

  useEffect(() => {
    let active = true;
    setReadyRoot(null);
    setSettings({});
    if (!root) return;
    void window.electronAPI.getAISettings(root).then(saved => {
      if (active) setSettings(saved);
    }).catch(error => {
      if (active) showError('加载 AI 配置失败', error);
    }).finally(() => {
      if (active) setReadyRoot(root);
    });
    return () => { active = false; };
  }, [root]);

  const refreshSelection = async () => {
    if (!root || readyRoot !== root) return;
    const current = ++revision.current;
    try {
      const saved = await window.electronAPI.getAISettings(root);
      if (current === revision.current && activeRoot.current === root) {
        setSettings(previous => ({ ...previous, selectedModels: saved.selectedModels ?? {} }));
      }
    } catch (error) {
      if (activeRoot.current === root) showError('加载模型选择失败', error);
    }
  };

  const patchAISettings = async (patch: AISettingsState) => {
    if (!root || readyRoot !== root || !Object.keys(patch).length) return;
    if (patch.selectedModels) revision.current++;
    setSettings(previous => ({ ...previous, ...patch }));
    try {
      await window.electronAPI.patchAISettings(root, patch);
    } catch (error) {
      if (activeRoot.current !== root) return;
      showError('保存 AI 配置失败', error);
      const saved = await window.electronAPI.getAISettings(root).catch(() => settings);
      if (activeRoot.current !== root) return;
      setSettings(previous => {
        const next = { ...previous };
        for (const key of Object.keys(patch) as (keyof AISettingsState)[]) {
          if (previous[key] === patch[key]) Object.assign(next, { [key]: saved[key] });
        }
        return next;
      });
    }
  };

  return { settings, readyRoot, patchAISettings, refreshSelection };
}
