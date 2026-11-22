import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MarkdownReading } from '../../src/renderer/src/components/MarkdownReading'
import { DEFAULT_WRITING_PREFERENCES } from '../../src/shared/manuscript'
import { applyAppTheme } from '../../src/renderer/src/themes/appThemes'
import type { SelectedTextContext } from '../../src/renderer/src/global'

declare global { interface Window { setReadingContent: (value: string) => void; setReadingTheme: (id: string) => void; readingContext: SelectedTextContext | null; readingCount: number; copiedReadingText: string } }
// Hidden Electron test windows have no OS clipboard focus; capture the external write.
Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { window.copiedReadingText = text } } })
window.setReadingTheme = id => applyAppTheme(id)
function Fixture() {
  const [content, setContent] = useState('十月过半，秋风已经带上了些许凉意。\n\n第二段重复：凉意。')
  const [context, setContext] = useState<SelectedTextContext | null>(null)
  window.setReadingContent = setContent
  return <><button id="outside">焦点移出</button><div style={{ width: 660, height: 350, display: 'flex', position: 'relative', margin: 24 }}>
    <MarkdownReading content={content} preferences={{ ...DEFAULT_WRITING_PREFERENCES, fontSize: 24, lineHeight: 1.8 }} filePath="/fiction/chapter.md" selectedTextContext={context} onSelectedTextChange={next => { window.readingContext = next; setContext(next) }} onSelectionCount={count => { window.readingCount = count }} />
  </div></>
}
window.setReadingTheme('nord-night')
createRoot(document.getElementById('root')!).render(<Fixture />)
