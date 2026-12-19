const workerApi = globalThis.browser ?? chrome
workerApi.action.onClicked.addListener(async tab => {
  const url = new URL(tab.url || 'about:blank')
  const game = url.origin === 'https://app.roll20.net' && /^\/editor(\/|$)/.test(url.pathname)
  let destination = game ? '#' + tab.id : ''
  if (game && workerApi.runtime.getBrowserInfo) {
    const granted = await workerApi.permissions.request({origins:['<all_urls>']}).catch(()=>false)
    if (!granted) destination = '?permission=denied'
  }
  await workerApi.tabs.create({
    windowId: tab.windowId,
    url: workerApi.runtime.getURL('capture.html') + destination
  })
})
