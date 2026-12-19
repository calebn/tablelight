function mapRequests(previous,observe){
 if(location.origin!=='https://app.roll20.net'||!/^\/editor(\/|$)/.test(location.pathname))return
 const since=previous?.origin===performance.timeOrigin?previous.now:0
 if(observe){
  if(globalThis.tablelightProbe)return
  const probe={start:Math.round(performance.now()),batches:[]}
  globalThis.tablelightProbe=probe
  const observer=new PerformanceObserver(list=>{
   const all=list.getEntries()
   const images=[]
   for(const e of all){
    const u=new URL(e.name),p=u.pathname.toLowerCase()
    if(!/^https?:$/.test(u.protocol))continue
    if(!(/\.(png|jpe?g|webp|gif|avif|bmp|ktx2?|basis|dzi|pbf)$/.test(p)||e.initiatorType==='img'||/tile|\/images\//.test(p)))continue
    const variant=p.match(/\/(thumb|med|max|original|large|small|medium|full)\./)?.[1]
    const grid=/(?:^|\/)\d{1,5}[/_-]\d{1,5}(?:\.\w+)?$/.test(p)||u.searchParams.has('x')&&u.searchParams.has('y')
    const type=grid?'coordinates':/tile|zoomify|deepzoom/.test(p)?'tiles':variant||(/\/images\//.test(p)?'asset':'other')
    const key=type+' '+(p.match(/\.(png|jpe?g|webp|gif|avif)$/)?.[1]||'misc')
    images.push({key,ms:Math.round(e.startTime),size:e.encodedBodySize})
   }
   probe.batches.push({count:all.length,images})
  })
  observer.observe({type:'resource',buffered:true})
  setTimeout(()=>{observer.disconnect();probe.done=true},60000)
  setTimeout(()=>{delete globalThis.tablelightProbe},180000)
  return
 }
 const probe=globalThis.tablelightProbe
 let extra=''
 if(probe){
  const images=probe.batches.flatMap(b=>b.images)
  const groups=new Map()
  for(const {key,ms,size} of images){
   const g=groups.get(key)||{n:0,min:ms,max:ms,bytes:0}
   g.n++;g.min=Math.min(g.min,ms);g.max=Math.max(g.max,ms);g.bytes=Math.max(g.bytes,size||0)
   groups.set(key,g)
  }
  extra='Load observer at '+probe.start+'ms: '+probe.batches.reduce((n,b)=>n+b.count,0)+' requests. '+Array.from(groups,([key,g])=>key+' ×'+g.n+' ('+g.min+'–'+g.max+'ms, largest '+g.bytes+' reported bytes)').join(', ')+'.'
 }
 const all=performance.getEntriesByType('resource')
 const dom=new Set(Array.from(document.images,i=>i.currentSrc||i.src))
 const rows=[],families=new Map(), assets=new Map()
 const seen=new Set()
 for(const e of all){
  const u=new URL(e.name)
  if(!/^https?:$/.test(u.protocol))continue
  const p=u.pathname.toLowerCase()
  const image=/\.(png|jpe?g|gif|avif|webp|bmp|ktx2?|basis|dzi|pbf)$/i.test(p)
  const tile=/(?:^|[\/_.-])(?:tiles?|deepzoom|zoomify|tilegroup\d*|dzi)(?:[\/_.-]|$)/.test(p)
  const coords=/(?:^|\/)(?:\d{1,3}\/)?\d{1,5}[/_-]\d{1,5}(?:\.\w+)?$/.test(p)||u.searchParams.has('x')&&u.searchParams.has('y')
  if(!(image||tile||coords||e.initiatorType==='img'||e.contentType?.startsWith('image/')))continue
  if(seen.has(e.name))continue
  seen.add(e.name)
  const file=p.split('/').pop().split('.')[0]
  const variant=['thumb','med','max','original','large','small','medium','full'].includes(file)?file:'other'
  const map=/(?:^|[\/_.-])(?:maps?|battlemap|background)(?:[\/_.-]|$)/.test(p)
  const asset=/\/images\/[0-9]+\//.test(p)
  const row={map,tile,coords,asset,variant,dom:dom.has(e.name),recent:e.startTime>=since}
  rows.push(row)
  if(coords||tile){
   const group=u.host+p.replace(/\d+/g,'#')
   families.set(group,(families.get(group)||0)+1)
  }
  if(asset){
   const id=p.match(/\/images\/[0-9]+\//)[0]
   if(!assets.has(id))assets.set(id,new Set())
   assets.get(id).add(variant)
  }
 }
 const count=fn=>rows.filter(fn).length
 const variants=[...new Set(rows.map(r=>r.variant))].map(v=>v+' '+count(r=>r.variant===v)).join(', ')
 const now=performance.now()
 return {now,origin:performance.timeOrigin,summary:[extra,
  all.length+' retained requests through '+Math.round(Math.max(0,...all.map(e=>e.startTime))/1000)+'s of '+Math.round(now/1000)+'s.',
  rows.length+' distinct image or tile candidates, '+count(r=>r.dom)+' in page image elements.',
  'Map labels '+count(r=>r.map)+', tile labels '+count(r=>r.tile)+', coordinate patterns '+count(r=>r.coords)+', largest tile family '+Math.max(0,...families.values())+'.',
  count(r=>r.asset)+' image asset requests for '+assets.size+' IDs. '+variants+'.',
  since?'Since last check: '+count(r=>r.recent)+' new candidates, '+count(r=>r.recent&&(r.coords||r.tile))+' tile-like.':''
 ].join(' ')}
}
const requestsApi = globalThis.browser ?? chrome
const requestInjection = requestsApi.runtime.getBrowserInfo ? {} : {injectImmediately:true}
let lastScan=0
document.getElementById('mapcheck').onclick=async()=>{
 const output=document.getElementById('mapreport')
 try{
  const tab=await requestsApi.tabs.get(targetTabId)
  if(!/^https:\/\/app\.roll20\.net\/editor(?:[/?#]|$)/.test(tab.url||''))throw Error()
  const [{result}]=await requestsApi.scripting.executeScript({target:{tabId:targetTabId},func:mapRequests,args:[lastScan]})
  lastScan={now:result.now,origin:result.origin}
  output.textContent=result.summary
 }catch{output.textContent='Unable to check requests. Reopen Tablelight from Roll20.'}
}

document.getElementById('observe').onclick=async()=>{
 const output=document.getElementById('mapreport')
 const tab=await requestsApi.tabs.get(targetTabId)
 if(!/^https:\/\/app\.roll20\.net\/editor(?:[/?#]|$)/.test(tab.url||''))return
 const listen=async(id,change)=>{
  if(id!==targetTabId||change.status!=='loading')return
  requestsApi.tabs.onUpdated.removeListener(listen)
  try{
   await requestsApi.scripting.executeScript({target:{tabId:id},func:mapRequests,args:[null,true],...requestInjection})
   output.textContent='Reload started. Check map requests after the board appears.'
  }catch{output.textContent='Could not start load observer.'}
 }
 requestsApi.tabs.onUpdated.addListener(listen)
 setTimeout(()=>requestsApi.tabs.onUpdated.removeListener(listen),15000)
 await requestsApi.tabs.reload(targetTabId)
}
