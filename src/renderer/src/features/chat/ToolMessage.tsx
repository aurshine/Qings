import React, { useId, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, FileDiff, FileOutput, FileText, Search, Workflow, Wrench } from 'lucide-react';
import { Button } from '../../components/ui/controls';
import type { ToolMessageUi } from '../../global';
import { MarkdownContent } from '../../components/MarkdownContent';
import { toolTextPage } from '../../../../shared/tool-display';
import { ToolDetails } from './ToolDetails';
import { ReadDetails, SearchDetails, ToolError, ToolExcerpt, readRange, resourceName, resultFields, resultItems, resultText, type ReadToolPageLoader } from './ToolResourceDetails';

const OPERATIONS = {
  read: { label: '读取', Icon: BookOpen },
  search: { label: '搜索', Icon: Search },
  edit: { label: '编辑', Icon: FileDiff },
  write: { label: '写入', Icon: FileOutput },
  move: { label: '移动', Icon: FileOutput },
} as const;

function parseResult(value: string | undefined): unknown {
  if (!value) return undefined;
  try { return JSON.parse(value); } catch { return value; }
}

function mutationExcerpt(value: unknown) {
  const text = resultText(value);
  const page = text === undefined ? undefined : toolTextPage(text, 0);
  return {
    value: page?.text,
    truncated: Boolean(page?.nextOffset),
    fetchMore: text === undefined ? undefined : async (offset: number) => toolTextPage(text, offset),
  };
}

export function ToolMessage({ message, loadReadPage, nested = false }: { message: ToolMessageUi; loadReadPage?: ReadToolPageLoader; nested?: boolean }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const { toolName, status, input = {}, subagentModel } = message;
  const delegation = toolName === 'subagent';
  const value = useMemo(() => parseResult(message.displayDetails ?? (status === 'success' ? message.output : undefined)), [message.displayDetails, message.output, status]);
  const result = resultFields(value);
  const operation = Object.hasOwn(OPERATIONS, toolName) ? OPERATIONS[toolName as keyof typeof OPERATIONS] : undefined;
  const Icon = delegation ? Workflow : operation?.Icon ?? Wrench;
  const label = delegation ? '子agent' : operation?.label ?? message.toolDisplayName ?? toolName.replaceAll('_', ' ');
  const { items, hits, hitResourceCount, readFailureCount, searchFailureCount } = useMemo(() => {
    const items = resultItems(result?.items);
    const hits = resultItems(result?.hits);
    const hitResourceCount = new Set(hits.map(hit => resultText(hit.path)).filter(Boolean)).size;
    return { items, hits, hitResourceCount, readFailureCount: items.filter(item => typeof item.error === 'string').length, searchFailureCount: resultItems(result?.errors).length };
  }, [result]);
  const failures = toolName === 'read' ? readFailureCount : toolName === 'search' ? searchFailureCount : 0;
  const path = resultText(result?.path) ?? resultText(input.path) ?? (toolName === 'move' ? resultText(input.from) : undefined);
  const requests = resultItems(input.requests);
  const destination = toolName === 'move' ? resultText(input.to) ?? resultText(resultItems(result?.completed_changes)[0]?.path) : undefined;
  const target = toolName === 'read'
    ? requests.map(item => resultText(item.path)).filter(Boolean).join('、') || path
    : [path, destination].filter(Boolean).join(' → ');
  const query = resultText(result?.query) ?? resultText(input.query);
  const readCount = requests.length || items.length || Number(Boolean(path));
  const readPath = resultText(items[0]?.path) ?? resultText(requests[0]?.path) ?? path;
  const task = resultText(input.task);
  const titleTarget = delegation ? undefined
    : toolName === 'read' ? nested && readCount === 1 && readPath
      ? [resourceName(readPath), items[0] && readRange(items[0])].filter(Boolean).join(' · ')
      : `${readCount} 个资源`
    : nested && toolName === 'search' && query ? `“${query}”` : target;
  const mutation = toolName === 'edit' || toolName === 'write';
  const changed = result?.changed === true || (result?.changed === undefined && resultItems(result?.completed_changes).some(change => change.path === path));
  const writeMode = input.mode === 'append' ? '追加' : input.mode === 'overwrite' ? '覆盖' : undefined;
  const failed = status === 'error' || (toolName === 'read' && failures > 0 && failures === items.length);
  const state = status === 'running' ? 'running' : failed ? 'error' : failures ? 'partial' : 'success';
  const stateLabel = { running: '运行中', error: '失败', partial: '部分失败', success: '已完成' }[state];
  const totalHits = resultFields(result?.pagination)?.total;
  const paginatedHits = typeof totalHits === 'number' && totalHits > hits.length;
  const hitCountLabel = toolName === 'search' && status === 'success' && Array.isArray(result?.hits)
    ? `${paginatedHits ? '本页命中' : '命中'} ${hitResourceCount} 个资源`
    : undefined;

  let summary: string | undefined;
  if (toolName === 'read') {
    if (items.length > 1) summary = `${items.length - readFailureCount} 项成功，${readFailureCount} 项失败`;
  } else if (toolName === 'search') {
    summary = Array.isArray(result?.hits) && !paginatedHits
      ? (hits.length ? `返回 ${hits.length} 条命中` : '本次无匹配结果')
      : undefined;
  } else if (mutation) {
    summary = writeMode;
    if (status === 'success' && toolName === 'edit' && changed) summary = '替换 1 处';
  }

  const errorText = message.error ?? resultText(result?.error) ?? '未记录失败原因';
  const attemptedEdit = status === 'error' && toolName === 'edit' ? resultText(input.old_text) : undefined;
  const report = resultText(result?.report);

  return <div className={nested ? 'chat-tool-card chat-subagent-step' : 'chat-tool-card'} data-state={state}>
    <Button type="button" className="chat-tool-trigger" aria-expanded={open} aria-controls={open ? detailsId : undefined} onClick={() => setOpen(value => !value)}>
      <span className="chat-tool-icon"><Icon size={15} aria-hidden="true" /></span>
      <span className="chat-tool-title">
        <strong>{label}</strong>{titleTarget && <span>{titleTarget}</span>}
        {hitCountLabel && <span className="chat-tool-hit-count">{hitCountLabel}</span>}
      </span>
      {(!delegation || open) && <span className="chat-tool-status">{stateLabel}</span>}
      <ChevronDown className="chat-tool-chevron" size={14} aria-hidden="true" />
    </Button>
    {open && <div className="chat-tool-body" id={detailsId}>
      {delegation && <>
        {task && <div className="chat-subagent-task"><div className="aw-text-muted">委派任务</div><p>{task}</p></div>}
        {status !== 'error' && subagentModel && <div><div className="aw-text-muted">执行模型</div><p>{subagentModel.provider}/{subagentModel.model}</p></div>}
        {Boolean(message.subagentSteps?.length) && <ol className="chat-subagent-timeline" aria-label="执行过程">
          {message.subagentSteps?.map(step => <li key={step.id}>
            {step.role === 'assistant' ? <div className="chat-subagent-note"><MarkdownContent content={step.content} /></div>
              : <ToolMessage message={step} nested loadReadPage={status !== 'running' && loadReadPage
                ? (index, offset) => loadReadPage(index, offset, step.toolCallId) : undefined} />}
          </li>)}
        </ol>}
        {status === 'success' && message.subagentSteps === undefined && <p className="aw-text-muted">未记录执行过程</p>}
        {status === 'success' && report && <details className="chat-subagent-report">
          <summary><FileText size={15} aria-hidden="true" />任务报告<ChevronDown size={14} aria-hidden="true" /></summary>
          <div className="chat-subagent-report-content">
            <MarkdownContent content={report} />
            {result?.report_preview_truncated === true && <p className="aw-text-muted">仅显示节选</p>}
          </div>
        </details>}
        {status === 'error' && <ToolError code={resultText(result?.code)} text={errorText} />}
      </>}
      {!delegation && <>
      {target && (toolName === 'read' ? !items.length : toolName !== 'search' || !Array.isArray(result?.hits)) &&
        <p className="chat-tool-path">{target}</p>}
      {toolName === 'search' && query && <p>搜索词 · {query}</p>}
      {summary && <p className="aw-text-muted">{summary}</p>}
      {status === 'running' ? null
        : status === 'error' ? <ToolError code={resultText(result?.code)} text={errorText} />
        : toolName === 'read' && result && Array.isArray(result.items) ? <ReadDetails result={result} requests={requests} loadReadPage={loadReadPage} />
        : toolName === 'search' && result && Array.isArray(result.hits) ? <SearchDetails result={result} path={path} />
        : mutation && changed && toolName === 'edit' ? <div className="chat-tool-diff">
          <ToolExcerpt tone="before" {...mutationExcerpt(input.old_text)} />
          <ToolExcerpt tone="after" {...mutationExcerpt(input.new_text)} />
        </div>
        : mutation && changed ? <ToolExcerpt {...mutationExcerpt(input.content)} />
        : mutation ? <p className="aw-text-muted">{result?.changed === false || resultText(result?.summary)?.startsWith('资源无需修改') ? '内容未变更' : '未记录内容变更'}</p>
        : toolName === 'move' && target ? null
        : value === undefined || operation ? <p className="aw-text-muted">未记录详情</p>
        : <ToolDetails result={value} />}
      {attemptedEdit && <details className="chat-tool-attempt"><summary>本次尝试替换的原文</summary><ToolExcerpt {...mutationExcerpt(attemptedEdit)} /></details>}
      </>}
    </div>}
  </div>;
}
