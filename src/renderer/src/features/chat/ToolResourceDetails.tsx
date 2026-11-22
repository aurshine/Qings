import React, { useState } from 'react';
import { Check, ChevronRight, FileText, Folder, X } from 'lucide-react';
import { Button } from '../../components/ui/controls';

type RecordValue = Record<string, unknown>;
const records = (value: unknown): RecordValue[] => Array.isArray(value)
  ? value.filter((item): item is RecordValue => !!item && typeof item === 'object' && !Array.isArray(item)) : [];
const text = (value: unknown) => typeof value === 'string' ? value : '';
const number = (value: unknown) => typeof value === 'number' ? value : undefined;

function ResourceRow({ path, note, error, directory, children }: {
  path: string; note?: string; error?: string; directory?: boolean; children?: React.ReactNode;
}) {
  const name = path.split('/').filter(Boolean).at(-1) || path || '资源';
  const heading = <>
    {children && <ChevronRight size={12} className="chat-tool-resource-chevron" aria-hidden="true" />}
    {error ? <X size={13} className="aw-text-muted shrink-0" aria-label="失败" />
      : directory ? <Folder size={13} className="shrink-0 aw-text-muted" />
        : <FileText size={13} className="shrink-0 aw-text-muted" />}
    <span className="min-w-0 flex-1">
      <span className="block font-medium break-words [overflow-wrap:anywhere]">{name}</span>
      <span className="block aw-text-muted break-words [overflow-wrap:anywhere]">{path}</span>
    </span>
    <span className="chat-tool-resource-note aw-text-muted">{error || note}</span>
  </>;
  return children ? <details className="chat-tool-resource">
    <summary className="chat-tool-resource-heading">{heading}</summary>
    <div className="chat-tool-resource-body">{children}</div>
  </details> : <div className="chat-tool-resource"><div className="chat-tool-resource-heading">{heading}</div></div>;
}

function ResourceList({ items, render }: { items: RecordValue[]; render: (item: RecordValue, index: number) => React.ReactNode }) {
  const [visible, setVisible] = useState(20);
  return <div>{items.slice(0, visible).map(render)}{items.length > visible &&
    <Button className="mt-2 w-full" onClick={() => setVisible(value => value + 20)}>还有 {items.length - visible} 项，显示更多</Button>}
  </div>;
}

function readNote(item: RecordValue): string {
  if (item.kind === 'directory') return '目录描述';
  const page = item.pagination as RecordValue | undefined;
  const start = number(page?.offset);
  const total = number(page?.total);
  const limit = number(page?.limit);
  const count = start === undefined || total === undefined || limit === undefined ? undefined : Math.max(0, Math.min(total - start + 1, limit < 0 ? total : limit));
  if (total === 0) return '空文件';
  if (start === 1 && page?.reached_end === true) return '全文';
  if (start !== undefined && count !== undefined) return count === 0 ? '本次未读到内容' : `第 ${start}–${start + count - 1} 行 · 部分读取`;
  return start === undefined ? '已读取' : `从第 ${start} 行读取${page?.reached_end === false ? ' · 部分读取' : ''}`;
}

export function ToolResourceDetails({ toolName, value, renderDetails }: {
  toolName: string; value: RecordValue; renderDetails: (value: unknown) => React.ReactNode;
}) {
  if (toolName === 'read' && Array.isArray(value.items)) {
    const items = records(value.items);
    const failed = items.filter(item => text(item.error)).length;
    return <div className="space-y-2">
      <p className="aw-text-muted">读取结果 · {items.length - failed} 项成功，{failed} 项失败</p>
      <ResourceList items={items} render={(item, index) => <ResourceRow key={index} path={text(item.path)} directory={item.kind === 'directory'} note={readNote(item)} error={text(item.error) ? '读取失败' : undefined}>
        {!text(item.error) && renderDetails(item)}
      </ResourceRow>} />
      {number(value.items_more) ? <p>另有 {String(value.items_more)} 项未保存在展示记录中。</p> : null}
    </div>;
  }
  if (toolName === 'search' && Array.isArray(value.hits)) {
    const hits = records(value.hits);
    const grouped = new Map<string, RecordValue[]>();
    for (const hit of hits) {
      const path = text(hit.path);
      const group = grouped.get(path) ?? [];
      group.push(hit); grouped.set(path, group);
    }
    const files = [...grouped].map(([path, hits]) => ({ path, hits }));
    const errors = records(value.errors);
    const page = value.pagination as RecordValue | undefined;
    return <div className="space-y-2">
      <p className="break-words [overflow-wrap:anywhere]">搜索“{text(value.query)}” · {text(value.path)}</p>
      <p className="aw-text-muted">本次返回 {hits.length} 条命中，涉及 {files.length} 个文件{page ? ` · 共 ${String(page.total)} 条命中` : ''}</p>
      {page?.reached_end === false && <p className="aw-text-muted">还有搜索结果未返回</p>}
      {errors.length > 0 && <p className="aw-text-muted">{errors.length} 项搜索失败，检索覆盖不完整</p>}
      {!hits.length && !errors.length && page?.total === 0 && <p className="aw-text-muted">本次无匹配结果</p>}
      <ResourceList items={files} render={(file, index) => <ResourceRow key={index} path={text(file.path)} note={`${records(file.hits).length} 条命中`}>
        <ResourceList items={records(file.hits)} render={(hit, index) => <div key={index} className="py-1">
          <span className="aw-text-muted">第 {String(hit.line)} 行</span>
          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{text(hit.text)}</p>
          {hit.text_preview_truncated === true && <span className="aw-text-muted">匹配片段仅展示摘要</span>}
        </div>} />
      </ResourceRow>} />
      <ResourceList items={errors} render={(error, index) => <ResourceRow key={index} path={text(error.path)} error="检索失败" />} />
      {number(value.hits_more) ? <p>另有 {String(value.hits_more)} 条命中未保存在展示记录中。</p> : null}
    </div>;
  }
  if (['edit', 'write', 'move'].includes(toolName) && typeof value.path === 'string') {
    const verbs: Record<string, string> = { edit: '修改', write: '写入', move: '移动' };
    const target = toolName === 'move' ? text(records(value.completed_changes)[0]?.path) : '';
    return <div className="space-y-2">
      <p className="flex items-center gap-1 aw-text-muted"><Check size={12} />{text(value.summary) || `${verbs[toolName]}完成`}</p>
      <ResourceRow path={value.path} directory={value.kind === 'directory'} note={target ? '→ ' + target : verbs[toolName]}>
        {renderDetails(value)}
      </ResourceRow>
    </div>;
  }
  return <>{renderDetails(value)}</>;
}
