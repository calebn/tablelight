
const captureApi=globalThis.browser ?? chrome
const snapshotCapture=typeof captureApi.tabs.captureTab==='function'
const $=id=>document.getElementById(id), view=$('view'), ctx=view.getContext('2d')
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
const film=canvas(960,540), sample=canvas(480,270)
const miniature=sample.getContext('2d',{willReadFrequently:false}), video=document.createElement('video')
video.muted=true
let source=video, stream, crop, drag, tracks=[], previous, mode='setup',timer, lastCheck, started, previewTimer, sessionFrame, sessionEnd, gameUrl, snapshotBusy
const pad=n=>String(n).padStart(2,'0'), clock=ms=>pad(Math.floor(ms/60000))+':'+pad(Math.floor(ms/1000)%60)
function preview(){
 ctx.drawImage(source,0,0,view.width,view.height)
 const r=drag||crop
 if(r){ctx.fillStyle='#030c1399';ctx.beginPath();ctx.rect(0,0,view.width,view.height);ctx.rect(...r);ctx.fill('evenodd');ctx.strokeStyle='#92f8cb';ctx.lineWidth=3;ctx.strokeRect(...r)}
 for(const t of tracks){if(!t.position)continue
 const [x,y]=t.position;ctx.strokeStyle='#ffda8e';ctx.lineWidth=3;ctx.beginPath();ctx.arc(x+crop[0],y+crop[1],t.radius,0,7);ctx.stroke()
 ctx.fillStyle='#ffda8e';ctx.font='bold 18px system-ui';ctx.fillText(t.id,x+crop[0]+t.radius,y+crop[1])}
 $('tokens').textContent=tracks.map(t=>t.id+'  '+(t.position?t.position.join(', ')+' px':'no clear match')).join('\n')
}
function captureReady(){return source===video?!!stream:!!source}
function captureSize(){return source===video?[video.videoWidth,video.videoHeight]:[source.width,source.height]}
function syncCaptureSize(){
 const [width,height]=captureSize()
 if(width===view.width&&height===view.height)return false
 view.width=width;view.height=height
 return true
}
async function sameGameTab(){
 const tab=await captureApi.tabs.get(targetTabId)
 if(tab.url===gameUrl)return true
 disconnect('Game tab navigated. Sharing ended.')
 return false
}
async function refreshCapture(){
 if(!snapshotCapture)return captureReady()
 if(snapshotBusy||mode==='done')return false
 snapshotBusy=true
 let bitmap,image
 try{
  if(!await sameGameTab()||mode==='done')return false
  const data=await captureApi.tabs.captureTab(targetTabId,{format:'png'})
  if(mode==='done'||!await sameGameTab())return false
  image=document.createElement('img')
  image.src=data
  await image.decode()
  const scale=compact.checked?Math.min(1,1600/image.naturalWidth,1000/image.naturalHeight):1
  if(scale<1){
   bitmap=canvas(Math.max(1,Math.floor(image.naturalWidth*scale)),Math.max(1,Math.floor(image.naturalHeight*scale)))
   bitmap.getContext('2d').drawImage(image,0,0,bitmap.width,bitmap.height)
  }else bitmap=await createImageBitmap(image)
  if(mode==='done')return false
  source.close?.()
  source=bitmap
  bitmap=null
  return true
 }finally{
  bitmap?.close?.()
  if(image)image.removeAttribute('src')
  snapshotBusy=false
 }
}
function release(){previous=null;clearInterval(layoutTimer);clearInterval(previewTimer);stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;source.close?.();source=video}
const targetTabId = Number(location.hash.slice(1))
const compact=$('compact')
compact.checked=globalThis.localStorage?.getItem('captureSizeV2')==='compact'
compact.onchange=()=>{
 if(mode!=='setup'||sessionReload)return
 localStorage.setItem('captureSizeV2',compact.checked?'compact':'native')
 release()
 location.reload()
}
function disconnect(message){
 if(mode==='running')return finish(message)
 if(mode==='done')return
 mode='done'
 release()
 ctx.clearRect(0,0,view.width,view.height)
 $('state').textContent='Stopped'
 $('status').textContent=message
 for(const id of ['stop','clear','reset','size','compact'])$(id).disabled=true
}
let longMap
let board,checking=false,layoutTimer,sessionReload=false
async function readBoard(){
 const [frame]=await captureApi.scripting.executeScript({target:{tabId:targetTabId},func:measureBoard,args:snapshotCapture?[gameUrl]:[]})
 return videoBounds(frame.result,view.width,view.height,!snapshotCapture)
}
function useBoard(){
 crop=board
 tracks=[]
 $('reset').disabled=!board
 $('help').textContent=board?'Whole canvas selected. Click Start session, or drag to narrow the area. Click token centers to track them.':'Canvas unavailable. Drag around the visible play area to select it manually.'
 showBounds()
}
function showBounds(){
 $('state').textContent=crop?(crop===board?'Whole canvas':'Custom area')+' · '+crop[2]+' × '+crop[3]+' at '+crop[0]+', '+crop[1]:'Preview only'
}
async function checkLayout(){
 if(checking||mode==='done'||sessionReload||sessionFrame||(snapshotCapture&&document.hidden))return
 checking=true
 try{
  if(snapshotCapture&&!await refreshCapture())return
  if(mode==='done'||sessionFrame||sessionReload)return
  const resized=snapshotCapture&&syncCaptureSize()
  const next=await readBoard()
  if(mode==='done'||sessionFrame||sessionReload)return
  if(resized||JSON.stringify(next)!==JSON.stringify(board)){
   if(mode==='running')return finish('Roll20 layout changed. Capture stopped.')
   board=next
   useBoard()
  }
  if(snapshotCapture)preview()
 }catch{disconnect('Unable to check the game layout. Reopen Tablelight from Roll20.')}
 finally{checking=false}
}
async function connect(){
 if(!targetTabId)return disconnect('Click Tablelight on a Roll20 game tab to capture its map.')
 const tab=await captureApi.tabs.get(targetTabId)
 if(!/^https:\/\/app\.roll20\.net\/editor(?:[/?#]|$)/.test(tab.url||''))return disconnect('Open Tablelight from the Roll20 editor.')
 gameUrl=tab.url
 captureApi.tabs.onUpdated.addListener((id,change)=>{
  if(id!==targetTabId||!(change.status==='loading'||change.url))return
  if(snapshotCapture&&change.url&&change.url!==gameUrl)return disconnect('Game tab navigated. Sharing ended.')
  if(sessionReload)return
  if(longMap && !change.url){pauseMap('Game reloading');return}
  if(longMap && change.url && /^https:\/\/app\.roll20\.net\/editor(?:[/?#]|$)/.test(change.url)){pauseMap('Game reloading');return}
  if(snapshotCapture&&!change.url)return
  disconnect('Game tab navigated. Sharing ended.')
 })
 captureApi.tabs.onRemoved.addListener(id=>{if(id===targetTabId)disconnect('Game tab closed.')})
 if(snapshotCapture){
  if(!await refreshCapture())return
  syncCaptureSize()
 }else{
  const limits=compact.checked ? {maxWidth:1600,maxHeight:1000,maxFrameRate:5} : {maxFrameRate:8}
  const streamId=await captureApi.tabCapture.getMediaStreamId({targetTabId})
  const incoming=await navigator.mediaDevices.getUserMedia({
   audio:false,video:{mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:streamId,...limits}}
  })
  if(mode==='done'){incoming.getTracks().forEach(t=>t.stop());return}
  stream=incoming
  stream.getVideoTracks()[0].onended=()=>disconnect('Tab sharing ended.')
  video.srcObject=stream
  await video.play()
  if(mode==='done')return
  syncCaptureSize()
 }
 board=await readBoard()
 if(mode==='done')return
 useBoard()
 compact.disabled=false
 layoutTimer=setInterval(checkLayout,500)
 preview()
 if(!snapshotCapture)previewTimer=setInterval(()=>{if(!document.hidden)preview()},250)
}
const point=e=>{const b=view.getBoundingClientRect();return [Math.max(0,Math.min(view.width,Math.round((e.clientX-b.left)*view.width/b.width))),Math.max(0,Math.min(view.height,Math.round((e.clientY-b.top)*view.height/b.height)))]}
let origin
view.onpointerdown=e=>{if(mode!=='setup'||!captureReady())return;origin=point(e);view.setPointerCapture(e.pointerId)}
view.onpointermove=e=>{if(!origin)return;const [x,y]=point(e),[a,b]=origin;drag=[Math.min(a,x),Math.min(b,y),Math.abs(x-a),Math.abs(y-b)];preview()}
view.onpointercancel=()=>{origin=drag=null}
view.onpointerup=e=>{
 if(!origin)return
 const [x,y]=point(e);origin=null
 if(drag&&drag[2]>=100&&drag[3]>=80){crop=drag;tracks=[];showBounds();$('help').textContent='Custom area selected. Use whole canvas to restore the automatic selection.'}
 else if(crop){
 const r=Math.round(crop[2]*Number($('size').value)/200),u=x-crop[0],v=y-crop[1]
 if(u>=r&&v>=r&&u+r<crop[2]&&v+r<crop[3])tracks.push({id:'T'+(tracks.length+1),position:[u,v],radius:r})
 }
 drag=null;preview()
}
$('size').oninput=()=>{$('pct').textContent=$('size').value+'%'}
$('clear').onclick=()=>{tracks=[];preview()}
$('reset').onclick=()=>{useBoard();preview()}
function sizeSessionFrames(){
 film.width=crop[2];film.height=crop[3]
 sample.width=Math.min(tracks.length?480:320,film.width)
 sample.height=Math.round(film.height*sample.width/film.width)
}
function measure(){
 miniature.drawImage(source,...crop,0,0,sample.width,sample.height)
 return miniature.getImageData(0,0,sample.width,sample.height).data
}
function locate(t,pixels,init){
 const w=sample.width,h=sample.height,k=w/film.width,r=Math.max(2,Math.round(t.radius*k*.83))
 if(init){
 const [x,y]=t.position.map(v=>Math.round(v*k));t.patch=[]
 for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++)if(i*i+j*j<=9){
 const delta=Math.round(i*r/3)*w+Math.round(j*r/3),p=4*(y*w+x+delta)
 t.patch.push([delta*4,pixels[p],pixels[p+1],pixels[p+2]])}
 return
 }
 if(t.position){
  const [x,y]=t.position.map(v=>Math.round(v*k))
  const center=4*(y*w+x)
  let error=0
  for(const [offset,red,green,blue] of t.patch){
   const q=center+offset
   error+=Math.abs(pixels[q]-red)+Math.abs(pixels[q+1]-green)+Math.abs(pixels[q+2]-blue)
  }
  if(error/(3*t.patch.length)<8)return
 }
 let best=Infinity,second=Infinity,bx=0,by=0
 for(let y=r;y<h-r;y+=2)for(let x=r;x<w-r;x+=2){
 const p=4*(y*w+x);let d=0
 for(const a of t.patch){const q=p+a[0];d+=Math.abs(pixels[q]-a[1])+Math.abs(pixels[q+1]-a[2])+Math.abs(pixels[q+2]-a[3]);if(d>second)break}
 if(d<best){if(Math.hypot(x-bx,y-by)>2*r)second=best;best=d;bx=x;by=y}
 else if(d<second&&Math.hypot(x-bx,y-by)>2*r)second=d
 }
 const n=t.patch.length*3
 t.position=best/n<26&&(second-best)/n>5?[Math.round(bx/k),Math.round(by/k)]:null
}
function record(ms,reason){
 const entry={ms,reason,positions:Object.fromEntries(tracks.map(t=>[t.id,t.position]))}
  const state=longMap
  entry.cropXYWH=crop
  state.pending++
  const image=new Promise(resolve=>film.toBlob(blob=>{
   if(blob)state.bytes+=blob.size
   resolve(blob)
  },'image/webp'))
  Promise.resolve(sessionFrame(entry,image)).finally(()=>state.pending--)
}
function detect(pixels){
 const ms=Date.now()-Date.parse(started)
 const time=clock(ms)
 if($('time').textContent!==time)$('time').textContent=time
 let changes=0
 if(previous)for(let i=0;i<pixels.length;i+=4)if(Math.abs(pixels[i]-previous[i])+Math.abs(pixels[i+1]-previous[i+1])+Math.abs(pixels[i+2]-previous[i+2])>82)changes++
 const ratio=changes/(pixels.length/4)
 if(!previous||ratio>.00015){
 const old=tracks.map(t=>t.position)
 tracks.forEach(t=>locate(t,pixels,!previous))
 const moved=tracks.some((t,i)=>t.position&&old[i]?Math.hypot(t.position[0]-old[i][0],t.position[1]-old[i][1])>Math.max(5,t.radius*.35):!!t.position!==!!old[i])
 const reason=!previous?'Opening':ratio>.105?'Possible reveal':moved?'Token change':ratio>.001?'Map change':null
 if(reason){
  if(previous && (ms-lastCheck<500 || longMap.bytes>snapshotBurstBytes))return
  if(longMap.pending>=2){longMap.dropped=true;return}
  return ()=>{record(ms,reason);lastCheck=ms;previous=pixels}
 }
 }
}
function finish(message='Capture stopped.'){
 if(mode!=='running')return
 if(previous&&!longMap.paused)sessionFrame({ms:Date.now()-Date.parse(started),reason:'Closing',positions:Object.fromEntries(tracks.map(t=>[t.id,t.position])),cropXYWH:crop},null)
 longMap=null
 mode='done';clearInterval(timer);$('stop').disabled=true;release()
 const end=sessionEnd;sessionFrame=sessionEnd=null;end(message)
}
function pauseMap(reason){
 if(!longMap)return
 longMap.stable=null
 if(longMap.paused)return
 longMap.paused=true
 longMap.onStatus(reason)
}
const snapshotBurstBytes=8*1024*1024
const snapshotBytesPerSecond=256*1024

async function sampleMap(){
 const state=longMap
 if(!state||state.busy)return
 state.busy=true
 try{
  if(!snapshotCapture&&(!video.videoWidth||video.readyState<2))return pauseMap('Waiting for game video')
  if(!snapshotCapture&&syncCaptureSize()){
   pauseMap('Tab resized')
  }
  const now=Date.now()
  if(state.last && now-state.last>10000)state.onStatus('Map sampling delayed '+Math.round((now-state.last)/1000)+' seconds',true)
  state.bytes=Math.max(0,state.bytes-Math.max(0,now-(state.last||now))*snapshotBytesPerSecond/1000)
  state.last=now
  const next=await readBoard()
  if(state!==longMap)return
  if(snapshotCapture){
   if(!await refreshCapture()||state!==longMap)return
   if(syncCaptureSize())return pauseMap('Tab resized')
  }
  if(!next&&(state.whole||board))return pauseMap('Canvas unavailable')
  const key=JSON.stringify([view.width,view.height,...(next||[])])
  if(key!==state.layout&&!state.paused)pauseMap('Layout changed')
  if(state.paused){
   if(!state.whole&&key!==state.layout)return
   if(state.stable!==key){state.stable=key;state.since=performance.now();return}
   if(performance.now()-state.since<1000)return
   if(key!==state.layout){
    board=next;crop=next;tracks=[]
    sizeSessionFrames()
   }
   tracks=tracks.filter(t=>t.position)
   state.layout=key;state.paused=false;previous=null
   state.onStatus(null)
  }
  const pixels=measure()
  const save=detect(pixels)
  if(save){
   film.getContext('2d').drawImage(source,...crop,0,0,film.width,film.height)
   const after=await readBoard()
   if(state!==longMap||state.paused)return
   if((!after&&state.whole)||key!==JSON.stringify([...captureSize(),...(after||[])]))return pauseMap('Layout changed')
   save()
   state.observe?.(pixels,sample.width,sample.height,crop,lastCheck)
  }
  if(state.dropped&&state.pending<2){state.dropped=false;state.onStatus('Storage fell behind',true)}
 }catch{if(state===longMap)pauseMap('Map check interrupted')}
 finally{state.busy=false}
}
function startSessionMap(sessionStarted,onFrame,onEnd,onStatus,observe){
 if(!crop||mode!=='setup'||!captureReady())return false
 if(captureSize()[0]!==view.width||captureSize()[1]!==view.height){disconnect('Tab resized. Reopen Tablelight to select a new crop.');return false}
 const timestamp=Date.parse(sessionStarted)
 if(!Number.isFinite(timestamp))return false
 sizeSessionFrames()
 clearInterval(previewTimer);previous=null;lastCheck=0;mode='running';started=sessionStarted
 sessionFrame=onFrame;sessionEnd=onEnd
 longMap={whole:crop===board,layout:JSON.stringify([view.width,view.height,...(board||[])]),pending:0,bytes:0,onStatus,observe}
 clearInterval(layoutTimer)
 for(const id of ['reset','clear','size','compact'])$(id).disabled=true
 $('state').textContent='Capturing';$('stop').disabled=false
 sampleMap();timer=setInterval(sampleMap,snapshotCapture?1000:200)
 return true
}
$('stop').onclick=()=>disconnect('Sharing stopped.')
connect().catch(error=>disconnect(error.message))

function inspectLibrary(expectedUrl){
 if(location.origin!=='https://app.roll20.net'||!/^\/editor(\/|$)/.test(location.pathname)||expectedUrl&&location.href!==expectedUrl)return 'Reopen Tablelight from the Roll20 editor.'
 const visible=el=>{
  const b=el.getBoundingClientRect()
  if(!b.width||!b.height||b.right<=0||b.bottom<=0||b.left>=innerWidth||b.top>=innerHeight)return false
  const hit=document.elementFromPoint((Math.max(0,b.left)+Math.min(innerWidth,b.right))/2,(Math.max(0,b.top)+Math.min(innerHeight,b.bottom))/2)
  return hit===el||el.contains(hit)||el.parentElement===hit||hit?.parentElement===el.parentElement
 }
 let root=document.querySelector('#imagedialog')
 if(!root||!visible(root))return 'Open the Art Library in Roll20, then check again.'
 const box=root.getBoundingClientRect()
 const items=[...document.querySelectorAll('img,[style*="url"],canvas,iframe')].filter(el=>{
  const b=el.getBoundingClientRect()
  return b.width>0&&b.height>0&&b.left>=box.left&&b.top>=box.top&&b.top<innerHeight&&b.left<innerWidth
 })
 const entries=new Map(performance.getEntriesByType('resource').map(e=>[e.name,e]))
 const images=new Map()
 let embedded=0
 for(const el of new Set([...root.querySelectorAll('*'),...items])){
  const b=el.getBoundingClientRect()
  if(!b.width||!b.height||b.left<box.left||b.top<box.top||b.top>=innerHeight||b.left>=innerWidth||!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue
  const sources=new Set()
  if(el.currentSrc)sources.add(el.currentSrc)
  for(const pseudo of [null,'::before','::after']){
   const style=getComputedStyle(el,pseudo)
   if(pseudo&&style.content==='none')continue
   for(const value of [style.backgroundImage,style.content]){
    for(const match of value.matchAll(/url\(["']?([^"')]+)/g))sources.add(match[1])
   }
  }
  for(const src of sources){
   if(!/^https?:/.test(src)){embedded++;continue}
   const url=new URL(src)
   const type=url.pathname.match(/\.(png|jpe?g|webp|gif|avif|svg)$/i)?.[1]?.toLowerCase()||'other'
   const size=el.naturalWidth?el.naturalWidth+'×'+el.naturalHeight:'CSS'
   images.set(src,{type,size,bytes:entries.get(src)?.encodedBodySize,matched:entries.has(src)})
  }
 }
 if(!images.size)return 'No visible HTTP images detected. '+embedded+' embedded image references. '+root.querySelectorAll('iframe').length+' frames. '+items.length+' candidates. '+root.querySelectorAll('*').length+' elements.'
 const counts=new Map()
 let matched=0,bytes=0
 for(const {type,size,bytes:length,matched:hit} of images.values()){
  const key=type+' '+size
  counts.set(key,(counts.get(key)||0)+1)
  if(hit)matched++
  bytes+=length||0
 }
 return images.size+' distinct visible images. '+matched+' exact request matches. '+Array.from(counts,([key,n])=>n+' × '+key).join(', ')+'. '+(bytes?bytes+' reported bytes.':'Response sizes unavailable.')
}
$('inspect').onclick=async()=>{
 const out=$('report')
 try{
  const tab=await captureApi.tabs.get(targetTabId)
  if(!/^https:\/\/app\.roll20\.net\/editor(?:[/?#]|$)/.test(tab.url||''))throw Error()
  const [frame]=await captureApi.scripting.executeScript({target:{tabId:targetTabId},func:inspectLibrary,args:snapshotCapture?[gameUrl]:[]})
  out.textContent=frame.result
 }catch{out.textContent='Reopen Tablelight from the Roll20 editor.'}
}
