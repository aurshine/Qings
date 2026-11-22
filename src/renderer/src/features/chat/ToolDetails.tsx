import React from 'react';
import { compactToolDetails } from '../../../../shared/tool-display';
import { ToolResourceDetails } from './ToolResourceDetails';

const LABELS: Record<string, string> = {
  path: '路径', destination: '目标路径', destination_order: '移动后顺序', absolutePath: '完整路径', name: '名称', title: '标题', id: '资源 ID',
  content: '内容', content_line_count: '本次读取行数', entries: '目录子项', information: '角色信息', old_text: '替换前', operation: '操作',
  new_text: '替换后', character_count: '长期记忆字符数',
  reached_end: '当前序列已读完', kind: '资源类型', agent: '子任务角色', report: '最终报告', searched_partitions: '已搜索分区', completeness: '检索覆盖', complete: '覆盖完整', failed: '分区失败', incomplete_files: '覆盖不完整的文件',
  line: '行位置', replacements: '替换次数', characters: '字符数',
  resources: '资源', related: '关联资源', matches: '匹配结果', hits: '检索结果', partition: '资源分区', resource_version: '原文版本', end_offset: '结束行', start: '起始位置', end: '结束位置', text: '文本', character: '角色',
  workspace: '工作区', plot: '剧情草图', pagination: '分页', area: '资源区域',
  sketch: '剧情卡', chain: '剧情链', status: '状态', truncated: '结果已截断',
  digest: '内容校验值', sha256: '内容校验值', recoverable: '可恢复',
  summary: '执行说明', before: '变更前', after: '变更后', deleted_resource: '删除的资源',
  completed_changes: '已完成的文件变更', written_files: '实际写入的文件',
  query: '搜索正则', search_scope: '搜索范围', limit: '返回数量上限', case_sensitive: '区分大小写',
  searched_scopes: '已搜索区域', searched_areas: '已搜索区域', skipped_scopes: '未授权或未开放的区域', errors: '区域搜索失败',
  scope: '资源区域', resource_type: '资源类型', match_type: '匹配位置', excerpt: '匹配片段',
  chains: '剧情链', sketches: '剧情卡', sketchIds: '剧情卡顺序', chainId: '所属剧情链', chain_id: '所属剧情链',
  type: '类型', relatedCharacters: '关联角色', related_characters: '关联角色',
  createdAt: '创建时间', updatedAt: '更新时间', updated_at: '更新时间', modified_at: '修改时间',
  word_count: '字数（不含空白）', order: '顺序', information_preview: '角色信息摘要', content_preview: '内容摘要',
  enabled: '启用', valid: '配置有效', read_only: '只读', source: '来源', description: '资源说明',
  localId: '本地 ID', local_id: '本地 ID', draft: '配置',
  tools: '可用工具', allowed_tools: '允许工具',
  routing: '适用范围', entrypoints: '入口', interaction: '交互权限',
  delegation: '委派权限', systemPrompt: '系统提示词', context: '上下文权限',
  active_agent: '接管会话的 Agent', from_agent: '原会话 Agent', to_agent: '目标 Agent', reason: '移交原因',
  requestId: '请求 ID', questions: '待补充问题', question: '问题', required: '必答', factOwner: '信息来源',
  call_id: '执行记录 ID', output_ref: '产物引用', offset: '起始位置（从 1 开始）', next_offset: '下次读取偏移',
  total_chars: '产物总字符数', startOffset: '选区起始偏移', endOffset: '选区结束偏移', length: '字符数',
  delegated_runs: '委派执行记录', agent_name: '执行 Agent', execution_status: '执行状态',
  tool: '工具', plot_cards_preserved: '保留剧情卡',
  result: '返回内容', items: '读取结果', linked_files: '关联文件', file_id: '文件 ID',
  missing: '关联已失效', chapter_order: '章节顺序', chapter_distance: '章节距离（负数为前文）',
  type_counts: '分类数量', association: '关联查询结果', total: '总数', chain_title: '所属剧情链',
  match_reason: '命中位置', scoped_pages: '各区域分页',
  changed_fields: '修改的字段', target_agent: '委派给', mode: '执行模式', complexity: '任务深度',
  deliver_to_user: '直接交付用户', requested: '本次调用条件', preview: '结果摘要', preview_truncated: '仅展示摘要',
};
function label(key: string): string {
  if (key.endsWith('_preview_truncated')) return `${label(key.slice(0, -18))}仅展示摘要`;
  if (key.endsWith('_word_count')) return `${label(key.slice(0, -11))}字数（不含空白）`;
  if (key.endsWith('_more')) return `${label(key.slice(0, -5))}另有条数`;
  return LABELS[key] ?? key;
}
const OPERATIONS: Record<string, string> = {
  file: '文件', directory: '目录', fiction: '正文', memory: '作品记忆', skill: 'Skill',
  used: '已使用', unavailable: '暂不可用（已回退）', skipped: '未使用', disabled: '未启用', sketch: '草图',
  replace: '替换', replace_all: '全部替换', insert: '插入', append: '追加到末尾',
  prepend: '插入到开头', overwrite: '覆盖', create: '创建', delete: '删除', applied: '已应用',
  update: '更新', running: '执行中', completed: '已结束', error: '失败', waiting_for_user: '等待用户补充',
  workspace: '工作区', characters: '角色', plot: '剧情', skills: 'Skills',
  plan: '规划', review: '审阅', execute: '执行', focused: '聚焦', standard: '标准', strict: '严格',
  filename: '文件名', name: '名称', title: '标题', content: '正文', metadata_or_content: '属性或正文',
};

function Value({ value, field, depth = 0, unit = '条目', readUnits = false }: { value: unknown; field?: string; depth?: number; unit?: string; readUnits?: boolean }) {
  if (value === null || typeof value !== 'object') {
    const text = typeof value === 'boolean' ? (value ? '是' : '否') : String(value ?? '—');
    const translated = field === 'changed_fields' ? label(text) : ['kind', 'partition', 'searched_partitions', 'operation', 'status', 'execution_status', 'scope', 'scopes', 'searched_scopes', 'searched_areas', 'skipped_scopes', 'mode', 'complexity', 'match_type'].includes(field ?? '') ? OPERATIONS[text] ?? text : text;
    return <div className="whitespace-pre-wrap break-words leading-5 [overflow-wrap:anywhere]">{text === '' ? '（空内容）' : translated}</div>;
  }
  if (depth >= 5) return <pre className="whitespace-pre-wrap break-words">{JSON.stringify(value, null, 2)}</pre>;
  if (Array.isArray(value)) {
    return value.length ? <div className="space-y-3">{value.map((item, index) => <div key={index} className="border-l pl-3" style={{ borderColor: 'var(--aw-border)' }}><Value value={item} field={field} depth={depth + 1} unit={unit} readUnits={readUnits} /></div>)}</div> : <span className="aw-text-muted">无记录</span>;
  }
  if (readUnits && 'kind' in value) unit = value.kind === 'file' ? '行' : '条目';
  return <dl className="space-y-3">{Object.entries(value).filter(([key]) => key !== 'error').map(([key, item]) => (
    <div key={key}>
      <dt className="mb-1 font-medium aw-text-muted">{key === 'offset' ? `起始${unit}（从 1 开始）` : key === 'total' ? `${unit}总数` : key === 'limit' ? `请求${unit}上限（负数读取剩余全部）` : label(key)}</dt>
      <dd><Value value={item} field={key} depth={depth + 1} unit={key === 'matches' ? '行' : unit} readUnits={readUnits} /></dd>
    </div>
  ))}</dl>;
}

// Only tool-produced output is shown here; model arguments and explanations are not evidence of execution.
export function ToolDetails({ result, toolName = '', input }: { result: string; toolName?: string; input?: Record<string, unknown> }) {
  let value: unknown = result;
  try {
    value = JSON.parse(result);
  } catch { /* Plain-text tool results remain readable. */ }
  if (toolName === 'search' && value && typeof value === 'object' && !Array.isArray(value) && !('query' in value) && typeof input?.query === 'string') {
    value = { query: input.query, ...value };
  }
  const compact = compactToolDetails(toolName, value);
  const renderDetails = (value: unknown) => <Value value={value} unit={toolName === 'search' ? '命中' : '条目'} readUnits={toolName === 'read'} />;
  return compact && typeof compact === 'object' && !Array.isArray(compact)
    ? <ToolResourceDetails toolName={toolName} value={compact as Record<string, unknown>} renderDetails={renderDetails} />
    : renderDetails(compact);
}
