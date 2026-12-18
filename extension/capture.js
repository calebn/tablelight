
const $=id=>document.getElementById(id), view=$('view'), ctx=view.getContext('2d')
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
const film=canvas(960,540), sample=canvas(480,270)
const miniature=sample.getContext('2d',{willReadFrequently:false}), video=document.createElement('video')
video.muted=true
let source=video, stream, crop, drag, tracks=[], previous, startTime, recorder, chunks=[], events=[], mode='setup',timer, lastCheck, started, previewTimer, pending=[], sessionFrame, sessionEnd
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
function release(){previous=null;clearInterval(layoutTimer);clearInterval(previewTimer);stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null}
const targetTabId = Number(location.hash.slice(1))
const compact=$('compact')
compact.checked=globalThis.localStorage?.getItem('captureSize')!=='native'
compact.onchange=()=>{
 if(mode!=='setup'||sessionReload)return
 localStorage.setItem('captureSize',compact.checked?'compact':'native')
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
 for(const id of ['start','stop','clear','reset','size','compact'])$(id).disabled=true
}
let longMap
let board,checking=false,layoutTimer,sessionReload=false
async function readBoard(){
 const [frame]=await chrome.scripting.executeScript({target:{tabId:targetTabId},func:measureBoard})
 return videoBounds(frame.result,view.width,view.height)
}
function useBoard(){
 crop=board
 tracks=[]
 $('start').disabled=!crop
 $('reset').disabled=!board
 $('help').textContent=board?'Whole canvas selected. Click Start session, or drag to narrow the area. Click token centers to track them.':'Canvas unavailable. Drag around the visible play area to select it manually.'
 showBounds()
}
function showBounds(){
 $('state').textContent=crop?(crop===board?'Whole canvas':'Custom area')+' · '+crop[2]+' × '+crop[3]+' at '+crop[0]+', '+crop[1]:'Preview only'
}
async function checkLayout(){
 if(checking||mode==='done'||sessionReload||sessionFrame)return
 checking=true
 try{
  const next=await readBoard()
  if(mode==='done'||sessionFrame||sessionReload)return
  if(JSON.stringify(next)!==JSON.stringify(board)){
   if(mode==='running')return finish('Roll20 layout changed. Capture stopped.')
   board=next
   useBoard()
  }
 }catch{disconnect('Unable to check the game layout. Reopen Tablelight from Roll20.')}
 finally{checking=false}
}
async function connect(){
 if(!targetTabId)return disconnect('Click Tablelight on a Roll20 game tab to capture its map.')
 chrome.tabs.onUpdated.addListener((id,change)=>{
  if(sessionReload||id!==targetTabId||!(change.status==='loading'||change.url))return
  if(longMap && !change.url){pauseMap('Game reloading');return}
  if(longMap && change.url && /^https:\/\/app\.roll20\.net\/editor(?:[/?#]|$)/.test(change.url)){pauseMap('Game reloading');return}
  disconnect('Game tab navigated. Sharing ended.')
 })
 chrome.tabs.onRemoved.addListener(id=>{if(id===targetTabId)disconnect('Game tab closed.')})
 const tab=await chrome.tabs.get(targetTabId)
 if(!/^https:\/\/app\.roll20\.net\/editor(?:[/?#]|$)/.test(tab.url||''))return disconnect('Open Tablelight from the Roll20 editor.')
 const limits=compact.checked ? {maxWidth:1600,maxHeight:1000,maxFrameRate:5} : {maxFrameRate:8}
 const streamId=await chrome.tabCapture.getMediaStreamId({targetTabId})
 const incoming=await navigator.mediaDevices.getUserMedia({
  audio:false,video:{mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:streamId,...limits}}
 })
 if(mode==='done'){incoming.getTracks().forEach(t=>t.stop());return}
 stream=incoming
 stream.getVideoTracks()[0].onended=()=>disconnect('Tab sharing ended.')
 video.srcObject=stream
 await video.play()
 if(mode==='done')return
 view.width=video.videoWidth
 view.height=video.videoHeight
 board=await readBoard()
 if(mode==='done')return
 useBoard()
 compact.disabled=false
 layoutTimer=setInterval(checkLayout,500)
 preview()
 previewTimer=setInterval(()=>{if(!document.hidden)preview()},250)
}
const point=e=>{const b=view.getBoundingClientRect();return [Math.max(0,Math.min(view.width,Math.round((e.clientX-b.left)*view.width/b.width))),Math.max(0,Math.min(view.height,Math.round((e.clientY-b.top)*view.height/b.height)))]}
let origin
view.onpointerdown=e=>{if(mode!=='setup'||!stream)return;origin=point(e);view.setPointerCapture(e.pointerId)}
view.onpointermove=e=>{if(!origin)return;const [x,y]=point(e),[a,b]=origin;drag=[Math.min(a,x),Math.min(b,y),Math.abs(x-a),Math.abs(y-b)];preview()}
view.onpointercancel=()=>{origin=drag=null}
view.onpointerup=e=>{
 if(!origin)return
 const [x,y]=point(e);origin=null
 if(drag&&drag[2]>=100&&drag[3]>=80){crop=drag;tracks=[];$('start').disabled=false;showBounds();$('help').textContent='Custom area selected. Use whole canvas to restore the automatic selection.'}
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
function measure(direct=false){
 if(direct)miniature.drawImage(source,...crop,0,0,sample.width,sample.height)
 else{
  film.getContext('2d').drawImage(source,...crop,0,0,film.width,film.height)
  miniature.drawImage(film,0,0,sample.width,sample.height)
 }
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
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='tablelight-'+started.replace(/[:.]/g,'-')+'-'+name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
function record(ms,reason){
 const entry={ms,reason,positions:Object.fromEntries(tracks.map(t=>[t.id,t.position]))}
 if(sessionFrame){
  const state=longMap
  entry.cropXYWH=crop
  state.pending++
  const image=new Promise(resolve=>film.toBlob(blob=>{
   if(blob)state.bytes+=blob.size
   resolve(blob)
  },'image/webp'))
  Promise.resolve(sessionFrame(entry,image)).finally(()=>state.pending--)
  return
 }
 events.push(entry)
 const button=document.createElement('button'),img=new Image()
 button.append(img,document.createTextNode(clock(ms)+' · '+reason));$('list').prepend(button)
 const thumb=canvas(180,Math.max(1,Math.round(180*film.height/film.width)));thumb.getContext('2d').drawImage(film,0,0,thumb.width,thumb.height);img.src=thumb.toDataURL('image/jpeg')
 button.disabled=true;pending.push(new Promise(resolve=>film.toBlob(blob=>{if(blob){button.disabled=false;button.onclick=()=>download(blob,ms+'.png')}resolve()})))
}
function tick(manual=false,verifiedPixels,defer=false){
 const ms=sessionFrame?Date.now()-Date.parse(started):Math.round(performance.now()-startTime)

 if(source===video&&(video.videoWidth!==view.width||video.videoHeight!==view.height)){finish('Tab size changed. Check the crop before restarting.');return}
 const pixels=verifiedPixels||measure()
 const time=clock(ms)
 if($('time').textContent!==time)$('time').textContent=time
 let changes=0
 if(previous)for(let i=0;i<pixels.length;i+=4)if(Math.abs(pixels[i]-previous[i])+Math.abs(pixels[i+1]-previous[i+1])+Math.abs(pixels[i+2]-previous[i+2])>82)changes++
 const ratio=changes/(pixels.length/4)
 if(!previous||ratio>.00015||manual||(!sessionFrame&&ms-lastCheck>1500)){
 const old=tracks.map(t=>t.position)
 tracks.forEach(t=>locate(t,pixels,!previous))
 const moved=tracks.some((t,i)=>t.position&&old[i]?Math.hypot(t.position[0]-old[i][0],t.position[1]-old[i][1])>Math.max(5,t.radius*.35):!!t.position!==!!old[i])
 const reason=!previous?'Opening':manual?'Bookmark':ratio>.105?'Possible reveal':moved?'Token change':ratio>.001?'Map change':!sessionFrame&&ms-lastCheck>15000?'Checkpoint':null
 if(reason){
  if(sessionFrame && previous && (ms-lastCheck<500 || longMap.bytes>snapshotBurstBytes))return
  if(sessionFrame && longMap.pending>=2){longMap.dropped=true;return}
  const save=()=>{record(ms,reason);lastCheck=ms;previous=pixels}
  if(defer)return save
  save()
 }
 }
 if(!sessionFrame||!document.hidden)preview()
 if(!sessionFrame&&(ms>=300000||events.length>=80))finish(events.length>=80?'80-frame limit reached.':'Capture complete.')
}
function finish(message='Capture stopped.'){
 if(mode!=='running')return
 if(sessionFrame){
  if(previous&&!longMap.paused)sessionFrame({ms:Date.now()-Date.parse(started),reason:'Closing',positions:Object.fromEntries(tracks.map(t=>[t.id,t.position])),cropXYWH:crop},null)
  longMap=null
  mode='done';clearInterval(timer);$('stop').disabled=$('mark').disabled=true;release()
  const end=sessionEnd;sessionFrame=sessionEnd=null;end(message);return
 }
 mode='done';clearInterval(timer);$('stop').disabled=$('mark').disabled=true;recorder.stop();release()
 $('help').textContent='Sharing ended. The timeline contains only the selected area.'
 $('status').textContent=message+' Save your files before closing.';$('state').textContent='Stopped'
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
  if(!video.videoWidth||video.readyState<2)return pauseMap('Waiting for game video')
  if(video.videoWidth!==view.width||video.videoHeight!==view.height){
   view.width=video.videoWidth;view.height=video.videoHeight
   pauseMap('Tab resized')
  }
  const now=Date.now()
  if(state.last && now-state.last>10000)state.onStatus('Map sampling delayed '+Math.round((now-state.last)/1000)+' seconds',true)
  state.bytes=Math.max(0,state.bytes-Math.max(0,now-(state.last||now))*snapshotBytesPerSecond/1000)
  state.last=now
  const next=await readBoard()
  if(state!==longMap)return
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
  const pixels=measure(!state.movie)
  const save=state.movie ? null : tick(false,pixels,true)
  if(state.movie||save){
   if(save)film.getContext('2d').drawImage(source,...crop,0,0,film.width,film.height)
   const after=await readBoard()
   if(state!==longMap||state.paused)return
   if((!after&&state.whole)||key!==JSON.stringify([video.videoWidth,video.videoHeight,...(after||[])]))return pauseMap('Layout changed')
   if(save)save()
   else{
    state.movie.draw(film)
    tick(false,pixels)
   }
  }
  if(state.dropped&&state.pending<2){state.dropped=false;state.onStatus('Storage fell behind',true)}
 }catch{if(state===longMap)pauseMap('Map check interrupted')}
 finally{state.busy=false}
}
function startSessionMap(sessionStarted,onFrame,onEnd,onStatus,movie){
 if(!crop||mode!=='setup'||!stream)return false
 if(video.videoWidth!==view.width||video.videoHeight!==view.height){disconnect('Tab resized. Reopen Tablelight to select a new crop.');return false}
 const timestamp=Date.parse(sessionStarted)
 if(!Number.isFinite(timestamp))return false
 sizeSessionFrames()
 clearInterval(previewTimer);previous=null;lastCheck=0;mode='running';started=sessionStarted;startTime=performance.now()
 sessionFrame=onFrame;sessionEnd=onEnd
 longMap={whole:crop===board,layout:JSON.stringify([view.width,view.height,...(board||[])]),pending:0,bytes:0,onStatus,movie}
 clearInterval(layoutTimer)
 for(const id of ['reset','clear','start','size','compact'])$(id).disabled=true
 $('state').textContent='Capturing';$('mark').disabled=true;$('stop').disabled=false
 sampleMap();timer=setInterval(sampleMap,200)
 return true
}
$('start').onclick=()=>{
 if(!crop||mode!=='setup')return
 if(video.videoWidth!==view.width||video.videoHeight!==view.height)return disconnect('Tab resized. Reopen Tablelight to select a new crop.')
 film.width=crop[2];film.height=crop[3];sample.width=Math.min(480,film.width);sample.height=Math.round(film.height*sample.width/film.width)
 const feed=film.captureStream(8);recorder=new MediaRecorder(feed,{mimeType:'video/webm'})
 recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
 recorder.onstop=()=>{feed.getTracks().forEach(t=>t.stop());$('movie').disabled=!chunks.length;$('data').disabled=false}
 clearInterval(previewTimer);previous=null;lastCheck=0;$('stop').textContent='Stop capture';mode='running';started=new Date().toISOString();startTime=performance.now()
 for(const id of ['reset','clear','start','size','compact'])$(id).disabled=true
 $('help').textContent='Recording the selected area. Rings are preview guides only. Token positions are estimates relative to this crop.'
 $('state').textContent='Recording';$('mark').disabled=$('stop').disabled=false
 recorder.start(1000);tick();timer=setInterval(()=>tick(),200)
}
$('stop').onclick=()=>disconnect('Sharing stopped.')
$('mark').onclick=()=>tick(true)
$('movie').onclick=()=>download(new Blob(chunks,{type:'video/webm'}),'map.webm')
$('data').onclick=()=>download(new Blob([JSON.stringify({started,source:'player tab',cropXYWH:crop,units:'estimated crop pixels from upper left, null when uncertain',events},null,2)],{type:'application/json'}),'timeline.json')
connect().catch(error=>disconnect(error.message))

function inspectLibrary(){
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
  const tab=await chrome.tabs.get(targetTabId)
  if(!/^https:\/\/app\.roll20\.net\/editor(?:[/?#]|$)/.test(tab.url||''))throw Error()
  const [frame]=await chrome.scripting.executeScript({target:{tabId:targetTabId},func:inspectLibrary})
  out.textContent=frame.result
 }catch{out.textContent='Reopen Tablelight from the Roll20 editor.'}
}
