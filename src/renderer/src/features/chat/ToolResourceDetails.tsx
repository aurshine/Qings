import React, { useMemo, useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/controls';
import type { ChatToolTextPage } from '../../../../shared/app-contracts';

export type ResultFields = Record<string, unknown>;
export type ReadToolPage = (index: number, offset: number) => Promise<ChatToolTextPage | null>;
export type ReadToolPageLoader = (index: number, offset: number, childCallId?: string) => Promise<ChatToolTextPage | null>;

export function resultFields(value: unknown): ResultFields | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as ResultFields : undefined;
}

export function resultItems(value: unknown): ResultFields[] {
  return Array.isArray(value) ? value.flatMap(item => {
    const fields = resultFields(item);
    return fields ? [fields] : [];
  }) : [];
}

export const resultText = (value: unknown) => typeof value === 'string' ? value : undefined;
export const resourceName = (path: string) => path.split('/').filter(Boolean).at(-1) || path;

export function ToolError({ code, text }: { code?: string; text: string }) {
  return <div className="chat-tool-error">
    {code && <code>{code}</code>}
    <p>{text}</p>
  </div>;
}

export function readRange(item: ResultFields): string {
  if (item.kind === 'directory') return '目录描述';
  const page = resultFields(item.pagination);
  const { offset, total, limit } = page ?? {};
  if (total === 0) return '空文件';
  if (typeof offset !== 'number') return '';
  if (typeof total !== 'number' || typeof limit !== 'number') return `从第 ${offset} 行读取`;
  const count = Math.max(0, Math.min(total - offset + 1, limit < 0 ? total : limit));
  return count > 1 ? `第 ${offset}–${offset + count - 1} 行`
    : count === 1 ? `第 ${offset} 行` : '本次未读到正文';
}

export function ToolExcerpt({ value, truncated, tone, fetchMore }: {
  value?: string; truncated?: boolean; tone?: 'before' | 'after';
  fetchMore?: (offset: number) => Promise<ChatToolTextPage | null>;
}) {
  const [extra, setExtra] = useState<ChatToolTextPage>();
  const [loadState, setLoadState] = useState<'ready' | 'loading' | 'missing' | 'failed'>('ready');
  const text = value === undefined && !extra ? undefined : (value ?? '') + (extra?.text ?? '');
  const nextOffset = extra ? extra.nextOffset : truncated ? value?.length ?? 0 : null;
  const loadMore = async () => {
    if (!fetchMore || nextOffset === null || loadState === 'loading') return;
    setLoadState('loading');
    try {
      const page = await fetchMore(nextOffset);
      if (!page) { setLoadState('missing'); return; }
      setExtra(current => ({ text: (current?.text ?? '') + page.text, nextOffset: page.nextOffset }));
      setLoadState('ready');
    } catch {
      setLoadState('failed');
    }
  };
  return <div className="chat-tool-excerpt" data-tone={tone}>
    {tone && <span className="chat-tool-excerpt-label">{tone === 'before' ? '− 原文' : '+ 改后'}</span>}
    {text === undefined || (!text && nextOffset !== null)
      ? <p className="aw-text-muted">未记录正文</p>
      : <pre>{text || '（空内容）'}</pre>}
    {nextOffset !== null && <div className="chat-tool-excerpt-footer">
      {text && <span className="chat-tool-excerpt-label">仅显示节选</span>}
      {fetchMore && loadState !== 'missing' && <Button onClick={() => void loadMore()} disabled={loadState === 'loading'} className="chat-tool-more">
        {loadState === 'loading' ? '加载中…' : loadState === 'failed' ? '加载失败，重试' : '加载其余内容'}
      </Button>}
      {loadState === 'missing' && <span role="status" className="aw-text-muted">未记录其余内容</span>}
    </div>}
  </div>;
}

function ResultList<T>({ items, render }: { items: T[]; render: (item: T, index: number) => ReactNode }) {
  const [visible, setVisible] = useState(20);
  return <>
    {items.slice(0, visible).map(render)}
    {items.length > visible && <Button className="chat-tool-more" onClick={() => setVisible(value => value + 20)}>显示其余 {items.length - visible} 项</Button>}
  </>;
}

export function ReadDetails({ result, requests, loadReadPage }: { result: ResultFields; requests: ResultFields[]; loadReadPage?: ReadToolPage }) {
  return <ResultList items={resultItems(result.items)} render={(item, index) => {
    const error = resultText(item.error);
    const path = resultText(item.path) || resultText(requests[index]?.path);
    return <div key={index} className="chat-tool-resource">
      <div className="chat-tool-resource-heading"><span>{path || '资源'}</span><span>{error !== undefined ? '读取失败' : readRange(item)}</span></div>
      {error !== undefined ? <ToolError code={resultText(item.code)} text={error} />
        : <ToolExcerpt value={resultText(item.text_preview)} truncated={item.text_preview_truncated === true}
          fetchMore={loadReadPage && (offset => loadReadPage(index, offset))} />}
    </div>;
  }} />;
}

function SearchHitText({ hit }: { hit: ResultFields }) {
  const value = resultText(hit.text) ?? '';
  const { start, length } = resultFields(hit.match) ?? {};
  if (typeof start !== 'number' || typeof length !== 'number' || start < 0 || length <= 0 || start + length > value.length) return <>{value}</>;
  return <>{value.slice(0, start)}<mark>{value.slice(start, start + length)}</mark>{value.slice(start + length)}</>;
}

export function SearchDetails({ result, path }: { result: ResultFields; path?: string }) {
  const { hits, groups, errors } = useMemo(() => {
    const groups = new Map<string, ResultFields[]>();
    const hits = resultItems(result.hits);
    for (const hit of hits) {
      const path = resultText(hit.path) ?? '资源';
      const group = groups.get(path);
      if (group) group.push(hit);
      else groups.set(path, [hit]);
    }
    return { hits, groups: [...groups], errors: resultItems(result.errors) };
  }, [result]);
  const page = resultFields(result.pagination);
  const total = page?.total;
  return <>
    {path && <p className="chat-tool-path">{path}</p>}
    {typeof total === 'number' && total > hits.length && <p className="aw-text-muted">本次返回 {hits.length} 条 · 共 {total} 条命中</p>}
    {page?.reached_end === false && <p className="aw-text-muted">还有搜索结果未返回</p>}
    <ResultList items={groups} render={([path, entries]) => <div key={path} className="chat-tool-resource">
      <div className="chat-tool-resource-heading"><span>{path}</span><span>{entries.length} 条命中</span></div>
      <ResultList items={entries} render={(hit, index) => <div className="chat-tool-hit" key={index}>
        <span>第 {String(hit.line ?? '—')} 行</span>
        <p><SearchHitText hit={hit} /></p>
        {hit.text_preview_truncated === true && <small>仅显示节选</small>}
      </div>} />
    </div>} />
    {errors.length > 0 && <p className="chat-tool-warning">{errors.length} 个资源未能搜索</p>}
    <ResultList items={errors} render={(error, index) => <div key={index} className="chat-tool-resource">
      <div className="chat-tool-resource-heading"><span>{resultText(error.path)}</span><span>检索失败</span></div>
      <ToolError code={resultText(error.code)} text={resultText(error.message) ?? '未记录失败原因'} />
    </div>} />
  </>;
}
