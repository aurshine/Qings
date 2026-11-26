import type { WorkspaceArea } from '../../../../shared/workspace-area'
import { useEffect, useMemo, useState } from 'react'
import type { ManuscriptSearchResponse } from '../../../../shared/manuscript'
import { showError } from '../../utils/toastManager'

export function useManuscriptSearch(rootPath: string | null, enabled: boolean, searchQuery: string, area: WorkspaceArea) {
  const [searchResults, setSearchResults] = useState<ManuscriptSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [collapsedSearchSources, setCollapsedSearchSources] = useState<Set<string>>(new Set());
  const searchGroups = useMemo(() => {
    const groups = new Map<string, ManuscriptSearchResponse['results']>();
    for (const result of searchResults?.results ?? []) {
      const matches = groups.get(result.path) ?? [];
      matches.push(result);
      groups.set(result.path, matches);
    }
    return [...groups.entries()];
  }, [searchResults]);
  useEffect(() => {
    let active = true;
    setSearchResults(null);
    setCollapsedSearchSources(new Set());
    setSearching(false);
    if (!rootPath || !enabled || !searchQuery.trim()) return;
    setSearching(true);
    const timer = setTimeout(() => {
      void window.electronAPI.searchManuscripts(searchQuery, rootPath!, area).then(results => { if (active) setSearchResults(results); }).catch(error => { if (active) showError('搜索文稿失败', error); }).finally(() => { if (active) setSearching(false); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [searchQuery, enabled, rootPath, area]);
  return { searchResults, searching, searchGroups, collapsedSearchSources, setCollapsedSearchSources }
}
