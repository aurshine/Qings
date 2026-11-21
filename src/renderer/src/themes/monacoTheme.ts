import * as monaco from 'monaco-editor/editor/editor.api'
import { getAppTheme } from './appThemes'

const registeredThemes = new Set<string>()

export function applyMonacoTheme(id: string) {
  const { id: themeId, scheme, colors, palette } = getAppTheme(id)
  if (!registeredThemes.has(themeId)) {
    monaco.editor.defineTheme(themeId, {
      base: scheme === 'dark' ? 'vs-dark' : 'vs',
      inherit: true,
      colors: {
        'editor.background': colors.background,
        'editor.foreground': colors.foreground,
        'editorCursor.foreground': palette.accent,
        'editor.selectionBackground': colors.selection,
        'editor.inactiveSelectionBackground': colors.inactiveSelection ?? colors.selection + '80',
        'editor.lineHighlightBackground': colors.currentLine,
        'editorGutter.background': colors.background,
        'editorLineNumber.foreground': palette.secondary,
        'editorLineNumber.activeForeground': palette.accent,
        'editorWidget.background': palette.panel,
        'editorWidget.foreground': colors.foreground,
        'diffEditor.insertedTextBackground': palette.success + '38',
        'diffEditor.removedTextBackground': palette.danger + '38',
        'diffEditor.insertedLineBackground': palette.success + '20',
        'diffEditor.removedLineBackground': palette.danger + '20',
      },
      rules: [
        { token: 'keyword', foreground: colors.foreground.slice(1), fontStyle: 'bold' },
        { token: 'markup.heading', foreground: palette.accent.slice(1), fontStyle: 'bold' },
        { token: 'markup.bold', foreground: colors.foreground.slice(1), fontStyle: 'bold' },
        { token: 'markup.italic', foreground: palette.secondary.slice(1), fontStyle: 'italic' },
        { token: 'string.link', foreground: palette.accent.slice(1), fontStyle: 'underline' },
      ],
    })
    registeredThemes.add(themeId)
  }
  monaco.editor.setTheme(themeId)
}
