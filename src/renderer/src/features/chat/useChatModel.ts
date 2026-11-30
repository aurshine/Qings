import { loadProjectUIState, queueProjectUIState } from '../../hooks/project-ui-state'
import { useEffect, useMemo, useState } from 'react'
import type { AppSettingsState } from '../../global'
import type { ProjectModelRef } from '../../../../shared/model-catalog'
import { getSelectableProjectModels, modelSelectionKey, useModelCatalog, type ProjectModelOption } from '../../modelProviders'

function parseStoredModelSelection(value: { model?: unknown; provider?: unknown } | undefined): ProjectModelRef | null {
  return typeof value?.model === 'string' && typeof value.provider === 'string' && value.model && value.provider
    ? { model: value.model, provider: value.provider }
    : null;
}

export function useChatModel(appSettings: AppSettingsState, rootPath: string | null) {
  const [selectedModel, setSelectedModel] = useState<ProjectModelRef | null>(null);
  const { providers, loading: modelsLoading } = useModelCatalog();
  useEffect(() => {
    setSelectedModel(null);
    if (!rootPath) return;
    let active = true;
    void loadProjectUIState(rootPath).then(ui => {
      if (active) setSelectedModel(parseStoredModelSelection(ui.chatModel));
    }).catch(error => console.warn('[chat] failed to load project model:', error));
    return () => { active = false; };
  }, [rootPath]);

  const modelOptions = useMemo(() => getSelectableProjectModels(providers, appSettings.selectedModels), [providers, appSettings.selectedModels]);

  const activeModelSelection = useMemo<ProjectModelOption | null>(() => {
    if (selectedModel && modelOptions.some(option => modelSelectionKey(option) === modelSelectionKey(selectedModel))) {
      return modelOptions.find(option => modelSelectionKey(option) === modelSelectionKey(selectedModel)) ?? null;
    }
    if (appSettings.defaultModel && appSettings.defaultProvider) {
      const configuredOption = modelOptions.find(
        option => option.model === appSettings.defaultModel && option.provider === appSettings.defaultProvider,
      );
      if (configuredOption) return configuredOption;
    }
    return modelOptions[0] ?? null;
  }, [appSettings.defaultProvider, appSettings.defaultModel, modelOptions, selectedModel]);

  const activeModelKey = activeModelSelection ? modelSelectionKey(activeModelSelection) : '';

  const handleModelChange = (value: string) => {
    const option = modelOptions.find(item => modelSelectionKey(item) === value);
    if (!option) return;
    setSelectedModel({ model: option.model, provider: option.provider });
    if (rootPath) queueProjectUIState(rootPath, { chatModel: { model: option.model, provider: option.provider } });
  };

  return { modelOptions, activeModelSelection, activeModelKey, modelsLoading, handleModelChange }
}
