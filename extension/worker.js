chrome.action.onClicked.addListener(async tab => {
  const url = new URL(tab.url || 'about:blank')
  const game = url.origin === 'https://app.roll20.net' && /^\/editor(\/|$)/.test(url.pathname)
  await chrome.tabs.create({
    windowId: tab.windowId,
    url: chrome.runtime.getURL('capture.html') + (game ? '#' + tab.id : '')
  })
})
