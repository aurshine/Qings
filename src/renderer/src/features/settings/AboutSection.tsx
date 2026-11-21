import React from 'react'
import {
  BookOpen,
  Bot,
  Brain,
  ChartNoAxesCombined,
  FileText,
  GitBranch,
  MessageSquare,
  Palette,
  SlidersHorizontal,
} from 'lucide-react'
import type { SectionProps } from './AppSettings'
import { AppUpdatePanel } from './AppUpdatePanel'
import { SnapshotCleanupPanel } from './SnapshotCleanupPanel'

const workspacePages = [
  { label: '文稿', icon: FileText, description: '管理作品文件与目录，阅读或编辑正文，并借助大纲、搜索和字数统计推进创作。' },
  { label: '写作助手', icon: MessageSquare, description: '与 AI 讨论情节、打磨文字；可引用文稿和剧情草图，并管理不同会话。' },
  { label: '剧情草图', icon: GitBranch, description: '按剧情链组织草图，编写故事节点、梳理情节顺序，并在阅读与编辑视图间切换。' },
  { label: 'Skill 管理', icon: BookOpen, description: '查看内置能力、启用项目 Skill，或编辑指令和参考资料，让助手按需使用专业流程。' },
  { label: '作品长期记忆', icon: Brain, description: '记录创作偏好、作品设定与项目约定，供后续 AI 创作持续参考。' },
  { label: '排版', icon: SlidersHorizontal, description: '统一调整当前作品正文、草图和记忆的字体、字号、行距、对齐及显示方式。' },
]

const settingsPages = [
  { label: '外观', icon: Palette, description: '选择界面主题，并设置作品背景图片及显示方式。' },
  { label: 'AI', icon: Bot, description: '管理 AI 服务、模型和 API 密钥，勾选聊天中可用的模型。' },
  { label: 'Token 用量', icon: ChartNoAxesCombined, description: '查看 Token 累计用量、每日输入与输出趋势，以及各模型的用量明细。' },
]

const pageGroups = [
  { id: 'about-workspace-pages', title: '创作页面', pages: workspacePages },
  { id: 'about-settings-pages', title: '设置页面', pages: settingsPages },
]

const AboutSection: React.FC<SectionProps> = ({ rootPath }) => {
  return (
    <div className="aw-settings-page">
      <header className="aw-page-heading"><h2>关于 Qings</h2></header>

      <section className="aw-settings-card">
        <div className="flex items-center justify-between gap-6">
          <div>
            <h3 className="aw-settings-card-title !text-base">Qings</h3>
            <p className="mt-1 text-sm aw-text-muted">AI 创作编辑器</p>
          </div>
          <div className="text-right">
            <p className="text-xs uppercase tracking-wider aw-text-muted">版本</p>
            <p className="mt-1 font-mono text-sm" data-testid="app-version">
              {__APP_VERSION__}
            </p>
          </div>
        </div>
        <AppUpdatePanel />
      </section>

      <SnapshotCleanupPanel key={rootPath} rootPath={rootPath} />

      {pageGroups.map(({ id, title, pages }) => <div key={id} className="mt-8" role="group" aria-labelledby={id}>
        <h3 id={id} className="mb-3 text-sm font-semibold">{title}</h3>
        <ul className="grid gap-3 sm:grid-cols-2">
          {pages.map(({ label, icon: Icon, description }) => (
            <li key={label} className="rounded-[var(--aw-radius-panel)] border p-4 transition-colors" style={{ borderColor: 'var(--aw-border-soft)', backgroundColor: 'var(--aw-panel-bg)' }}>
              <h4 className="flex items-center gap-2 text-sm font-medium">
                <Icon size={16} className="text-accent" aria-hidden="true" />
                {label}
              </h4>
              <p className="mt-2 text-sm leading-6 aw-text-muted">{description}</p>
            </li>
          ))}
        </ul>
      </div>)}
    </div>
  )
}

export default AboutSection
