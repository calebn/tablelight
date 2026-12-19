import {observeEffects} from './effects.mjs'
import {createSession} from './session.mjs'
import {readChat} from './chat.mjs'
import {candidate, selection} from './candidates.mjs'
import {saveAsset} from './archive.mjs'

function readArtwork(watch,previousCount) {
  if (location.origin !== 'https://app.roll20.net' || !/^\/editor(\/|$)/.test(location.pathname)) return
  const fresh = !globalThis.tablelightArtCache
  const entries = globalThis.tablelightArtCache ??= new Map()
  function remember(resources) {
    for (const entry of resources) {
      if (!/^https:\/\/files\.d20\.io\/(images|marketplace)\/\d+\/[\w-]+\/(med|max|original)\.(jpe?g|webp|png|gif|webm|mp4|apng)(?:[?#]|$)/.test(entry.name)) continue
      const name = entry.name.split(/[?#]/)[0]
      if (!entries.has(name)) entries.set(name, new Date(performance.timeOrigin + entry.startTime).toISOString())
    }
  }
  if (watch && !globalThis.tablelightArtObserver) {
    const observer = new PerformanceObserver(list => remember(list.getEntries()))
    observer.observe({type:'resource', buffered:true})
    globalThis.tablelightArtObserver = observer
  }
  if (!watch) {
    globalThis.tablelightArtObserver?.disconnect()
    delete globalThis.tablelightArtObserver
  }
  if (!watch || fresh || previousCount===null) remember(performance.getEntriesByType('resource'))
  if (!fresh && watch && previousCount===entries.size) return {unchanged:true}
  const result = [...entries]
  if (!watch) delete globalThis.tablelightArtCache
  return result
}

const ui = id => document.getElementById(id)
const collectorApi = globalThis.browser ?? chrome
const firefox = typeof collectorApi.runtime.getBrowserInfo === 'function'
const injection = firefox ? {} : {injectImmediately:true}
const report = message => { ui('assetreport').textContent = message }
if (firefox) {
  ui('progress').textContent='Changing low memory resets token selection. Files save in Tablelight inside your browser’s downloads folder. Keep both tabs open and the computer awake.'
  ui('collect').textContent='Watch and save to downloads'
  ui('stop').textContent='Stop preview'
  if (new URLSearchParams(location.search).get('permission')==='denied') {
    ui('progress').textContent='Firefox requires access to all websites for tab screenshots. Click Tablelight on the Roll20 game tab again and allow access to start capturing.'
    ui('sessionStart').disabled = ui('collect').disabled = true
  }
}

async function chooseFolder(options) {
  if (!firefox) return window.showDirectoryPicker(options)
  const {firefoxDirectory} = await import('./firefox-storage.mjs')
  return firefoxDirectory()
}

let session
let queue = Promise.resolve()
async function scan(current) {
  const [{result}] = await collectorApi.scripting.executeScript({
    target:{tabId:targetTabId}, func:readArtwork, args:[!!current,current?.assetCount ?? null], ...injection
  })
  if (!result || result.unchanged || current !== session) return
  if (current) current.assetCount=result.length
  const assets = new Map()
  for (const [name,time] of result) {
    const asset = candidate(name,time)
    if (!asset) continue
    const key = asset.id + '.' + asset.ext
    if (!assets.has(key) || asset.variant==='max') assets.set(key,asset)
  }
  ui('found').textContent = [...assets.values()].map(a => a.id+' · '+a.variant).join('\n') || 'No retained artwork requests.'
  if (!current) return
  for (const [key,asset] of assets) {
    if ((current.ids && !current.ids.has(asset.id)) || current.results.has(key)) continue
    current.results.set(key,'queued')
    queue = queue.then(async () => {
      if (current !== session) return
      try {
        const {status,width,height} = await saveAsset(current.folder,asset,current.effects?.register)
        current.results.set(key,status+' '+width+'×'+height)
      } catch (error) {
        current.results.set(key,'failed ('+error.name+')')
      }
      if (current.auto) {
        const statuses = [...current.results.values()]
        report(statuses.filter(s=>s.startsWith('saved')).length+' saved · '+statuses.filter(s=>s==='queued').length+' pending · '+statuses.filter(s=>s.startsWith('failed')).length+' failed')
        if (current.results.get(key).startsWith('failed')) gap(current,'Could not save '+asset.id)
      } else if (session === current) report((firefox?'Downloads/'+current.folder.path+' · ':'')+[...current.ids].map(id => id+' '+([...current.results].find(([k])=>k.startsWith(id+'.'))?.[1]||'waiting')).join(' · '))
    })
  }
}
function check() {
  const current = session
  scan(current).catch(() => {
    if (current === session) report('Unable to read requests. Open Tablelight from the Roll20 game.')
  })
}
function updated(id,change) {
  if (id === targetTabId && change.status === 'loading') { session.assetCount=null; check() }
}
ui('discover').onclick = check
ui('collect').onclick = async () => {
  try {
    const ids = selection(ui('wanted').value)
    const folder = await chooseFolder({mode:'readwrite',startIn:'downloads'})
    session = {ids,folder,results:new Map(),timer:setInterval(check,2000)}
    ui('compact').disabled = ui('sessionStart').disabled = true
    ui('wanted').disabled = ui('collect').disabled = true
    ui('endwatch').disabled = ui('rescan').disabled = false
    report('Watching for '+ids.size+' assets.'+(firefox?' Saving to Downloads/'+folder.path+'.':'')+' Reload the game if requests have expired.')
    collectorApi.tabs.onUpdated.addListener(updated)
    check()
  } catch (error) { report(error.message) }
}
ui('rescan').onclick = async () => {
  if (mode === 'running' || captureReady()) return report(firefox?'Stop the preview before reloading the game.':'Stop sharing before reloading the game.')
  await queue
  if (!session) return
  session.results.clear()
  session.assetCount=null
  report('Waiting for game requests…')
  try { await collectorApi.tabs.reload(targetTabId) } catch { report('Unable to reload game.') }
}
function stopWatching() {
  if (!session || session.auto) return
  ui('compact').disabled = ui('sessionStart').disabled = false
  clearInterval(session.timer)
  collectorApi.tabs.onUpdated.removeListener(updated)
  session = undefined
  ui('wanted').disabled = ui('collect').disabled = false
  ui('endwatch').disabled = ui('rescan').disabled = true
  report('Stopped watching. Any write in progress will finish.')
  check()
}
ui('endwatch').onclick = stopWatching
window.addEventListener('pagehide',stopWatching)

function progress(current) {
  const {frames,messages,bytes} = current.auto.counts
  ui('progress').textContent = [(firefox?'Downloads/'+current.auto.folder.path:current.auto.folder.name), frames+' frames ('+(bytes/1048576).toFixed(1)+' MiB)', messages+' messages',
    current.chatStatus, current.mapStatus, current.error].filter(Boolean).join(' · ')
}
function gap(current,reason) {
  current.error = reason
  progress(current)
  current.auto.gap(reason).catch(()=>{ui('progress').textContent='Session storage failed. Check disk space and folder permissions.'})
}
async function poll(current,action) {
  try {
    const [{result}] = await collectorApi.scripting.executeScript({
      target:{tabId:targetTabId},func:readChat,args:[action,current.auto.started,current.ack],...injection
    })
    if (!result) throw Error('Chat inaccessible')
    await current.auto.chat(result.messages)
    current.ack = result.messages.map(m=>m.id)
    if (action==='stop' && current.ack.length) await collectorApi.scripting.executeScript({
      target:{tabId:targetTabId},func:readChat,args:['stop',current.auto.started,current.ack]
    })
    current.chatStatus = result.ready ? 'Chat connected' : 'Waiting for chat'
    if (!result.ready && action!=='stop' && !current.missing) gap(current,'Chat unavailable')
    current.missing = !result.ready
  } catch {
    if (!current.missing) gap(current,'Chat interrupted or write failed')
    current.missing = true
    current.chatStatus = 'Chat interrupted'
    if (action==='stop') current.stopFailed = true
  }
  progress(current)
}
function refresh(current,action='poll') {
  if (current.busy || current.ending) return
  current.busy = Promise.all([poll(current,action),scan(current).catch(()=>{
    if (!current.artMissing) gap(current,'Artwork requests unavailable')
    current.artMissing = true
  })]).finally(()=>{current.busy=null})
}
async function prepareGame(current) {
  sessionReload = true
  const observe = (id,change)=>{
    if (id===targetTabId && change.status==='loading') scan(current).catch(()=>{})
  }
  collectorApi.tabs.onUpdated.addListener(observe)
  try {
    await collectorApi.tabs.reload(targetTabId)
    await collectorApi.tabs.update(targetTabId,{active:true})
    let since, prior
    const deadline = Date.now()+60000
    while (Date.now()<deadline && !current.ending) {
      await new Promise(resolve=>setTimeout(resolve,500))
      try {
        const tab = await collectorApi.tabs.get(targetTabId)
        if (!/^https:\/\/app\.roll20\.net\/editor(?:[/?#]|$)/.test(tab.url||'')) break
        if (!await refreshCapture()) { prior=null; continue }
        if (firefox) syncCaptureSize()
        const next = await readBoard()
        if (!next || tab.status!=='complete' || JSON.stringify(prior)!==JSON.stringify(next)) {
          prior=next
          since=Date.now()
        } else if (Date.now()-since>=3000) {
          board=next
          useBoard()
          return
        }
      } catch { prior=null }
    }
    throw Error('Game did not finish loading')
  } finally {
    collectorApi.tabs.onUpdated.removeListener(observe)
    sessionReload=false
  }
}

ui('sessionStart').onclick = async () => {
  if (session || !crop || mode!=='setup' || !captureReady()) {
    ui('progress').textContent='Wait for the map preview or reopen Tablelight from the game.'
    return
  }
  ui('compact').disabled = ui('sessionStart').disabled = ui('collect').disabled = true
  try {
    const parent = await chooseFolder({id:'tablelight',mode:'readwrite',startIn:'downloads'})
    const auto = await createSession(parent)
    const current = session = {auto,folder:auto.folder,results:new Map(),ack:[],mapStatus:'Map connected'}
    ui('reloadFirst').disabled = true
    current.effects=observeEffects(auto, message=>{ui('effects').textContent=message}, reason=>gap(current,reason))
    if (!firefox) {
      const tab=await collectorApi.tabs.getCurrent().catch(()=>null)
      if (tab?.autoDiscardable) {
        try {
          await collectorApi.tabs.update(tab.id,{autoDiscardable:false})
          current.protectedTab=tab.id
        } catch { gap(current,'Chrome memory saver protection unavailable') }
      }
    }
    ui('manual').open=false
    ui('observe').disabled = true
    ui('sessionEnd').disabled = false
    ui('stop').textContent='Stop map only'
    ui('help').textContent='Session files save as you play. Keep both tabs open and the computer awake.'
    if (ui('reloadFirst').checked) {
      ui('progress').textContent='Reloading Roll20 and watching for art. Capture starts once the board settles.'
      try { await prepareGame(current) } catch {
        if (!current.ending) gap(current,'Game reload interrupted')
      }
      if (current.ending) return
    }
    auto.metadata.cropXYWH = crop
    refresh(current,'start')
    current.timer = setInterval(()=>refresh(current),2000)
    if (!startSessionMap(auto.started,
      (entry,image)=>auto.frame(entry,image).then(()=>progress(current)).catch(()=>gap(current,'Map frame write failed')),
      reason=>{
        current.mapStatus = 'Map stopped'
        ui('state').textContent='Map stopped'
        if (!current.ending) gap(current,reason)
      },(reason,notice)=>{
        if (notice) return gap(current,reason)
        current.mapStatus=reason?'Map paused':'Map connected'
        ui('state').textContent=reason?'Map paused':'Capturing'
        if (reason) gap(current,reason)
        else {
          current.error=''
          current.auto.gap('Map resumed').catch(()=>gap(current,'Session storage failed'))
          progress(current)
        }
      },current.effects.observe)) gap(current,'Map unavailable')
    progress(current)
  } catch (error) {
    ui('progress').textContent=error.message
    ui('compact').disabled = ui('sessionStart').disabled = ui('collect').disabled = false
  }
}

async function endSession() {
  const current = session
  if (!current?.auto || current.ending) return
  current.ending = true
  const ended = new Date().toISOString()
  ui('sessionEnd').disabled = true
  clearInterval(current.timer)
  disconnect('Session ended.')
  ui('state').textContent='Saving'
  await current.busy
  current.stopFailed = false
  await poll(current,'stop')
  if (current.stopFailed && current.ack) {
    current.stopFailed = false
    await poll(current,'stop')
  }
  await scan(current).catch(()=>gap(current,'Final artwork scan unavailable'))
  await queue
  await current.effects.finish()
  if (current.protectedTab) await collectorApi.tabs.update(current.protectedTab,{autoDiscardable:true}).catch(()=>{})
  session = undefined
  check()
  try {
    await current.auto.close(ended)
    current.chatStatus = 'Session ended'
    progress(current)
    ui('state').textContent='Stopped'
    ui('help').textContent=current.auto.metadata.gaps.length || current.stopFailed ? 'Session saved with gaps. Check session.json.' : 'Saved locally. Reopen Tablelight from Roll20 to start another session.'
  } catch { ui('progress').textContent='Could not finalize session. Check the saved files.' }
}
ui('sessionEnd').onclick = endSession
collectorApi.tabs.onRemoved.addListener(id=>{if(id===targetTabId)endSession()})
window.addEventListener('beforeunload',event=>{
  if (session?.auto) {event.preventDefault();event.returnValue=true}
})
