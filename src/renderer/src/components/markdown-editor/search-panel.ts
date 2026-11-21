import { type EditorView, type Panel, type ViewUpdate, runScopeHandlers } from '@codemirror/view'
import { SearchQuery, getSearchQuery, setSearchQuery, openSearchPanel, closeSearchPanel, findNext, findPrevious, replaceNext, replaceAll } from '@codemirror/search'

function button(label: string, content: string, action: () => void, icon = false) {
  const element = document.createElement('button')
  element.type = 'button'
  element.setAttribute('aria-label', label)
  if (icon) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    const path = document.createElementNS(svg.namespaceURI, 'path')
    path.setAttribute('d', content)
    svg.append(path)
    element.append(svg)
  } else element.textContent = content
  element.onclick = action
  return element
}

/** Owns presentation only; CodeMirror owns queries, matches and edit transactions. */
export class EditorSearchPanel implements Panel {
  readonly dom = document.createElement('div')
  readonly top = true
  private searchField = this.input('search', '查找')
  private replaceField = this.input('replace', '替换为')
  private replaceRow = document.createElement('div')
  private toggle = button('展开替换', 'M9 5l7 7-7 7', () => this.expandReplace(!!this.replaceRow.hidden), true)
  private options: { key: 'caseSensitive' | 'wholeWord' | 'regexp'; element: HTMLButtonElement }[]

  constructor(private view: EditorView) {
    this.dom.className = 'aw-editor-search'
    this.dom.setAttribute('role', 'search')
    this.dom.setAttribute('aria-label', '文档查找与替换')
    this.searchField.setAttribute('main-field', 'true')
    this.toggle.name = 'toggle-replace'
    this.toggle.setAttribute('aria-expanded', 'false')
    this.options = ([['caseSensitive', '区分大小写', 'Aa'], ['wholeWord', '全词匹配', 'ab'], ['regexp', '正则表达式', '.*']] as const).map(([key, label, text]) => ({
      key, element: button(label, text, () => this.commit({ [key]: !getSearchQuery(view.state)[key] })),
    }))
    const field = document.createElement('div')
    field.className = 'aw-editor-search-field'
    field.append(this.searchField, ...this.options.map(option => option.element))
    const row = document.createElement('div')
    row.className = 'aw-editor-search-row'
    row.append(this.toggle, field,
      button('上一处（Shift+Enter）', 'M12 19V5m-7 7 7-7 7 7', () => { findPrevious(view) }, true),
      button('下一处（Enter）', 'M12 5v14m-7-7 7 7 7-7', () => { findNext(view) }, true),
      button('关闭（Esc）', 'M6 6l12 12M6 18 18 6', () => { closeSearchPanel(view) }, true))
    this.replaceRow.className = 'aw-editor-search-row aw-editor-replace-row'
    this.replaceRow.hidden = true
    this.replaceRow.append(this.replaceField,
      button('替换当前匹配', '替换', () => { replaceNext(view) }),
      button('全部替换', '全部', () => { replaceAll(view) }))
    this.dom.append(row, this.replaceRow)
    this.dom.addEventListener('keydown', event => {
      // Enter confirms an IME candidate before it can navigate or replace text.
      if (event.isComposing || event.keyCode === 229) return
      if (runScopeHandlers(view, event, 'search-panel')) event.preventDefault()
      else if (event.key === 'Enter' && (event.target === this.searchField || event.target === this.replaceField)) {
        event.preventDefault()
        if (event.target === this.replaceField) replaceNext(view)
        else (event.shiftKey ? findPrevious : findNext)(view)
      }
    })
    this.sync()
  }

  private input(name: string, label: string) {
    const input = document.createElement('input')
    input.type = 'text'
    input.name = name
    input.placeholder = label
    input.setAttribute('aria-label', label)
    input.autocomplete = 'off'
    input.spellcheck = false
    input.oninput = () => this.commit()
    return input
  }

  private commit(options: Partial<Pick<SearchQuery, 'caseSensitive' | 'wholeWord' | 'regexp'>> = {}) {
    const query = new SearchQuery({ ...getSearchQuery(this.view.state), search: this.searchField.value, replace: this.replaceField.value, ...options })
    this.view.dispatch({ effects: setSearchQuery.of(query) })
  }

  private expandReplace(expanded: boolean) {
    if (this.view.state.readOnly) return
    this.replaceRow.hidden = !expanded
    this.toggle.setAttribute('aria-expanded', String(expanded))
    this.toggle.setAttribute('aria-label', expanded ? '收起替换' : '展开替换')
    if (expanded) this.replaceField.focus()
    else this.searchField.focus()
    this.view.requestMeasure()
  }

  private sync() {
    const query = getSearchQuery(this.view.state)
    if (this.searchField.value !== query.search) this.searchField.value = query.search
    if (this.replaceField.value !== query.replace) this.replaceField.value = query.replace
    this.searchField.setAttribute('aria-invalid', String(!!query.search && !query.valid))
    for (const { key, element } of this.options) element.setAttribute('aria-pressed', String(query[key]))
    this.toggle.hidden = this.view.state.readOnly
    if (this.view.state.readOnly) {
      if (this.replaceRow.contains(this.view.root.activeElement)) this.searchField.focus()
      this.replaceRow.hidden = true
      this.toggle.setAttribute('aria-expanded', 'false')
    }
  }

  update(_update: ViewUpdate) { this.sync() }
  mount() { this.searchField.select() }
}

export function openEditorSearch(view: EditorView, replace = false) {
  openSearchPanel(view)
  if (replace && !view.state.readOnly) {
    const toggle = view.dom.querySelector<HTMLButtonElement>('[name=toggle-replace]')
    if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click()
    view.dom.querySelector<HTMLInputElement>('[name=replace]')?.focus()
  }
  return true
}
