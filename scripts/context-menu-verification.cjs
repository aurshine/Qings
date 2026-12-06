const assert = require('node:assert/strict')

/** Exercise the real feature trigger and shared surface, including native focus restoration. */
exports.verifyContextMenu = async (window, selector, scrollSelector) => {
  const run = code => window.webContents.executeJavaScript(code, true)
  const settle = () => new Promise(resolve => setTimeout(resolve, 80))
  const trigger = `document.querySelector(${JSON.stringify(selector)})`
  const key = composing => run(`(() => {
    const trigger = ${trigger}; trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, isComposing: ${composing}, bubbles: true, cancelable: true }));
  })()`)
  await key(true); await settle()
  assert.equal(await run(`!!document.querySelector('[role="menu"]')`), false, 'IME composition must not open a context menu')
  await key(false); await settle()
  const opened = await run(`({ menu: !!document.querySelector('[role="menu"]'), focused: document.querySelector('[role="menu"] button') === document.activeElement, active: document.activeElement?.outerHTML.slice(0, 200) })`)
  assert.equal(opened.focused, true, 'Shift+F10 must focus the first menu action: ' + JSON.stringify(opened))
  await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }))`)
  await settle()
  assert.equal(await run(`!!document.querySelector('[role="menu"]')`), true, 'Composing Escape must not dismiss the menu')
  await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`)
  await settle()
  assert.equal(await run(`document.activeElement === ${trigger} && !document.querySelector('[role="menu"]')`), true, 'Escape must close the menu and return focus')
  await key(false); await settle()
  await run(`document.querySelector(${JSON.stringify(scrollSelector)}).dispatchEvent(new Event('scroll'))`)
  await settle()
  assert.equal(await run(`!document.querySelector('[role="menu"]')`), true, 'Scrolling the feature must dismiss its menu')
  const [width, height] = window.getSize()
  const sidebarOpen = "document.querySelector('.workbench-sidebar')?.hidden === false"
  const sidebarWasOpen = await run(sidebarOpen)
  const restoreSidebar = async () => {
    const open = await run(sidebarOpen)
    if (open !== sidebarWasOpen) {
      await run(`document.querySelector('[aria-label="${sidebarWasOpen ? '展开侧边栏' : '收起侧边栏'}"]').click()`)
      await new Promise(resolve => setTimeout(resolve, 300))
    }
  }
  try {
    window.setSize(760, height); await settle()
    // Compact layouts intentionally collapse the sidebar; reopen the feature before testing it.
    await restoreSidebar()
    await run(`${trigger}.dispatchEvent(new MouseEvent('contextmenu', { clientX: innerWidth - 1, clientY: innerHeight - 1, bubbles: true, cancelable: true }))`)
    await settle()
    assert.equal(await run(`(() => { const rect = document.querySelector('[role="menu"]').getBoundingClientRect(); return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight })()`), true, 'Menus must stay inside narrow windows')
    await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`)
    await settle()
  } finally { window.setSize(width, height); await settle(); await restoreSidebar() }
}
