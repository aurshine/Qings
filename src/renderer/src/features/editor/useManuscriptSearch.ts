import type { WorkspaceArea } from '../../../../shared/workspace-area'
import { useEffect, useMemo, useState } from 'react'
import type { ManuscriptSearchResponse } from '../../../../shared/manuscript'
import { formatDiagnosticMessage } from '../../../../shared/diagnostic-text'

type Request = { key: string; revision: number }
type Outcome = Request & (
  { response: ManuscriptSearchResponse; error?: never } | { error: string; response?: never }
)

export function useManuscriptSearch(rootPath: string | null, enabled: boolean, query: string, area: WorkspaceArea) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const [revision, setRevision] = useState(0);
  const key = JSON.stringify([rootPath, area, query]);
  const current = outcome?.key === key ? outcome : null;
  const settled = current?.revision === revision;
  const searchResults = current?.response;
  const pending = Boolean(rootPath && enabled && query.trim() && !settled);
  const retry = () => setRevision(previous => previous + 1);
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
    if (!rootPath) return;
    const partition = '/' + area;
    const affectsSearch = (path: string) => path === '/' || path === partition || path.startsWith(partition + '/');
    return window.electronAPI.onAiResourceChanged(event => {
      if (event.projectRef !== rootPath || event.scope !== 'workspace' || event.kind === 'metadata') return;
      const paths = event.resourceIds ?? [event.path ?? event.resourceId];
      if (paths.some(affectsSearch) || (event.previousPath && affectsSearch(event.previousPath))) retry();
    });
  }, [rootPath, area]);

  useEffect(() => {
    if (pending) setRequest(current => current?.key === key && current.revision === revision ? current : { key, revision });
  }, [pending, key, revision]);

  useEffect(() => {
    if (!rootPath || settled || request?.key !== key || request.revision !== revision) return;
    let active = true;
    const timer = setTimeout(() => {
      void window.electronAPI.searchManuscripts(query, rootPath, area).then(response => {
        if (active) setOutcome({ ...request, response });
      }).catch(cause => {
        if (!active) return;
        const error = formatDiagnosticMessage(cause, '搜索文稿失败');
        setOutcome({ ...request, error });
        void window.electronAPI.reportError('search', error).catch(() => {});
      });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [request, key, revision, settled, query, rootPath, area]);

  return { searchResults, searchGroups, pending, error: pending ? undefined : current?.error, retry };
}
