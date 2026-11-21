import { useCallback, useState } from 'react';
import type { SelectedTextContext } from '../global';

export function useSelectedText() {
  const [selectedTextContext, setSelectedTextContext] = useState<SelectedTextContext | null>(null);
  const updateSelectedText = useCallback((context: SelectedTextContext) => {
    if (!context.text.trim() || context.startOffset === context.endOffset) return;
    setSelectedTextContext(context);
  }, []);

  const clearSelectedText = useCallback(() => {
    setSelectedTextContext(null);
  }, []);

  return {
    selectedTextContext,
    updateSelectedText,
    clearSelectedText,
  };
}
