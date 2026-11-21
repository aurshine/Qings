import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor/editor/editor.api'
// Selective feature imports do not include the icon font used by editor widgets.
import 'monaco-editor/features/codicon/register'
import 'monaco-editor/features/codeEditor/register'
import 'monaco-editor/editor/browser/coreCommands'
import 'monaco-editor/features/gotoLine/register'
import 'monaco-editor/features/clipboard/register'
import 'monaco-editor/features/find/register'
import 'monaco-editor/features/contextmenu/register'
import 'monaco-editor/features/wordOperations/register'
import 'monaco-editor/features/lineSelection/register'
import 'monaco-editor/features/tokenization/register'
import 'monaco-editor/features/readOnlyMessage/register'
import 'monaco-editor/features/diffEditor/register'
import 'monaco-editor/languages/definitions/markdown/register'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'

// Bundle the local worker explicitly; Diff computation must work offline in Electron.
self.MonacoEnvironment = { getWorker: () => new EditorWorker() }
loader.config({ monaco })
