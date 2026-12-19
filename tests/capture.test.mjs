import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'

test('whole-canvas sessions recover after sidebar changes and keep sampling after eight hours',async()=>{
  let now=0, shade=0, area=[0,0,800,600], timer
  const events=[], alerts=[], draws=[]
  const context={
    drawImage(){},beginPath(){},rect(){},fill(){},fillRect(){},strokeRect(){},clearRect(){},
    getImageData(){return {data:new Uint8Array(400).fill(shade)}}
  }
  const element=()=>({
    width:800,height:600,videoWidth:800,videoHeight:600,readyState:4,
    getContext:()=>context,toBlob:cb=>cb(new Blob(['frame'])),play:async()=>{}
  })
  const page=vm.createContext({
    document:{hidden:true,createElement:element,getElementById:element},
    location:{hash:'#1'},performance:{now:()=>now},Date:class extends Date{static now(){return now}},
    setInterval(fn,ms){if(ms===200)timer=fn},clearInterval(){},
    chrome:{
      tabs:{onUpdated:{addListener(){}},onRemoved:{addListener(){}},get:async()=>({url:'https://app.roll20.net/editor/'})},
      tabCapture:{getMediaStreamId:async()=>1},scripting:{executeScript:async()=>[{result:area}]}
    },
    measureBoard(){},videoBounds:x=>x,
    navigator:{mediaDevices:{getUserMedia:async()=>({getVideoTracks:()=>[{}],getTracks:()=>[]})}}
  })
  vm.runInContext(await readFile(new URL('../extension/capture.js',import.meta.url),'utf8'),page)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(page.startSessionMap(new Date(0).toISOString(),entry=>events.push(entry),()=>{},s=>alerts.push(s),(_pixels,_w,_h,crop)=>draws.push(crop[2])),true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(draws,[800])
  area=null;now+=1000
  await timer()
  area=[0,0,600,600]
  now+=1000;await timer()
  assert.equal(draws.length,1)
  now+=1000;await timer()
  assert.equal(draws.at(-1),600)
  assert.deepEqual(alerts,['Canvas unavailable',null])
  for(let n=0;n<100;n++){now+=1000;shade=255-shade;await timer()}
  assert.ok(events.length>80)
  now=8*3600000;shade=255-shade
  await timer()
  assert.equal(events.at(-1).ms,now)
  assert.equal(events.at(-1).cropXYWH[2],600)
  page.disconnect('Session ended.')
  assert.equal(events.at(-1).reason,'Closing')
})


test('default sessions draw full frames only for saved changes',async()=>{
  let now=0, shade=0, timer, checks=0
  const draws=[], frames=[]
  const element=()=>{
    const el={width:800,height:600,videoWidth:800,videoHeight:600,readyState:4,play:async()=>{},toBlob:cb=>cb(new Blob(['frame']))}
    el.getContext=()=>({drawImage(){draws.push([el.width,el.height])},getImageData(){return {data:new Uint8Array(400).fill(shade)}},beginPath(){},rect(){},fill(){},strokeRect(){}})
    return el
  }
  const page=vm.createContext({document:{hidden:true,createElement:element,getElementById:element},location:{hash:'#1'},performance:{now:()=>now},Date:class extends Date{static now(){return now}},setInterval(fn,ms){if(ms===200)timer=fn},clearInterval(){},chrome:{tabs:{onUpdated:{addListener(){}},onRemoved:{addListener(){}},get:async()=>({url:'https://app.roll20.net/editor/'})},tabCapture:{getMediaStreamId:async()=>1},scripting:{executeScript:async()=>{checks++;return [{result:[0,0,800,600]}]}}},measureBoard(){},videoBounds:x=>x,navigator:{mediaDevices:{getUserMedia:async()=>({getVideoTracks:()=>[{}],getTracks:()=>[]})}}})
  vm.runInContext(await readFile(new URL('../extension/capture.js',import.meta.url),'utf8'),page)
  await new Promise(resolve=>setImmediate(resolve))
  page.startSessionMap(new Date(0).toISOString(),entry=>frames.push(entry),()=>{},()=>{})
  await new Promise(resolve=>setImmediate(resolve))
  draws.length=0;checks=0
  now=1000;await timer()
  assert.equal(checks,1)
  assert.deepEqual(draws,[[320,240]])
  shade=255;now=2000;await timer()
  assert.equal(checks,3)
  assert.deepEqual(draws.slice(1),[[320,240],[800,600]])
  assert.equal(frames.length,2)
})

async function firefoxPage({compact=false}={}) {
  const gameUrl='https://app.roll20.net/editor/?game=1'
  const state={url:gameUrl,now:0,shade:0,width:2400,height:1800,area:{width:1200,height:900,left:0,top:0,right:800,bottom:600},captures:0,closed:0}
  const timers=new Map(), frames=[], alerts=[], draws=[], observed=[], ends=[], elements=new Map()
  const element=()=>{
    const el={width:960,height:540}
    let shade
    el.getContext=()=>({
      drawImage(source,...args) {
        shade=source.shade
        el.shade=shade
        draws.push({size:[el.width,el.height],source:[source.width,source.height],args})
      },
      getImageData(){return {data:new Uint8Array(400).fill(shade)}},
      beginPath(){},rect(){},fill(){},strokeRect(){},clearRect(){}
    })
    el.toBlob=cb=>cb(new Blob(['frame']))
    return el
  }
  const document={
    hidden:true,
    createElement(tag) {
      if(tag==='img')return {
        async decode(){
          Object.assign(this,JSON.parse(this.src))
          this.naturalWidth=this.width
          this.naturalHeight=this.height
        },
        removeAttribute(){}
      }
      return element()
    },
    getElementById(id){
      if(!elements.has(id))elements.set(id,element())
      return elements.get(id)
    }
  }
  const page=vm.createContext({
    document,location:{hash:'#7'},performance:{now:()=>state.now},Date:class extends Date{static now(){return state.now}},
    localStorage:{getItem:()=>compact?'compact':'native'},
    setInterval(fn,ms){timers.set(ms,fn);return ms},
    clearInterval(ms){timers.delete(ms)},
    createImageBitmap:async image=>({width:image.width,height:image.height,shade:image.shade,close(){state.closed++}}),
    browser:{
      tabs:{
        onUpdated:{addListener(){}},onRemoved:{addListener(){}},
        get:async()=>({url:state.url}),
        async captureTab(id,options) {
          assert.equal(id,7)
          assert.equal(options.format,'png')
          state.captures++
          if(state.hold)await state.hold
          return JSON.stringify({width:state.width,height:state.height,shade:state.shade})
        }
      },
      scripting:{executeScript:async({args})=>{
        assert.equal(args[0],gameUrl)
        return [{result:state.area}]
      }}
    }
  })
  vm.runInContext(await readFile(new URL('../extension/bounds.js',import.meta.url),'utf8'),page)
  vm.runInContext(await readFile(new URL('../extension/capture.js',import.meta.url),'utf8'),page)
  await new Promise(resolve=>setImmediate(resolve))
  const start=()=>page.startSessionMap(new Date(0).toISOString(),entry=>frames.push(entry),reason=>ends.push(reason),status=>alerts.push(status),(_pixels,_w,_h,crop)=>observed.push([...crop]))
  const tick=async()=>{state.now+=1000;await timers.get(1000)?.()}
  return {page,state,document,timers,frames,alerts,ends,draws,observed,elements,start,tick}
}

test('Firefox preview idles when hidden and captures changed native-size map crops',async()=>{
  const {state,document,timers,frames,draws,observed,start,tick,page}=await firefoxPage()
  assert.equal(state.captures,1)
  await timers.get(500)()
  assert.equal(state.captures,1)
  document.hidden=false
  await timers.get(500)()
  assert.equal(state.captures,2)
  assert.equal(start(),true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(observed,[[0,0,1600,1200]])
  assert.equal(timers.has(500),false)
  assert.deepEqual(draws.at(-1).size,[1600,1200])
  assert.deepEqual(draws.at(-1).source,[2400,1800])
  await tick()
  assert.equal(frames.length,1)
  state.shade=255
  await tick()
  assert.equal(frames.length,2)
  assert.deepEqual([...frames.at(-1).cropXYWH],[0,0,1600,1200])
  assert.equal(state.closed,state.captures-1)
  page.disconnect('Session ended.')
  assert.equal(state.closed,state.captures)
  const captures=state.captures
  await tick()
  assert.equal(state.captures,captures)
})

test('Firefox compact capture scales its source before saving a crop',async()=>{
  const {draws,observed,start,page}=await firefoxPage({compact:true})
  assert.equal(start(),true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(observed,[[0,0,888,666]])
  assert.deepEqual(draws.at(-1).size,[888,666])
  assert.deepEqual(draws.at(-1).source,[1333,1000])
  page.disconnect('Session ended.')
})

test('Firefox samples do not overlap and an in-flight screenshot is discarded on navigation',async()=>{
  const {state,frames,observed,ends,start,tick}=await firefoxPage()
  assert.equal(start(),true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(frames.length,1)
  state.shade=255
  let release
  state.hold=new Promise(resolve=>{release=resolve})
  const captures=state.captures
  const pending=tick()
  await new Promise(resolve=>setImmediate(resolve))
  await tick()
  assert.equal(state.captures,captures+1)
  state.url='https://app.roll20.net/editor/?game=2'
  release()
  await pending
  assert.deepEqual(ends,['Game tab navigated. Sharing ended.'])
  assert.equal(observed.length,1)
  assert.equal(frames.filter(frame=>frame.reason!=='Closing').length,1)
  assert.equal(state.closed,state.captures-1)
})

test('Firefox discards a changed frame when the crop layout changes during capture',async()=>{
  const {state,frames,observed,alerts,start,tick,page}=await firefoxPage()
  assert.equal(start(),true)
  await new Promise(resolve=>setImmediate(resolve))
  state.shade=255
  let release
  state.hold=new Promise(resolve=>{release=resolve})
  const pending=tick()
  await new Promise(resolve=>setImmediate(resolve))
  state.area={...state.area,right:600}
  release()
  state.hold=null
  await pending
  assert.equal(frames.length,1)
  assert.deepEqual(alerts,['Layout changed'])
  await tick()
  assert.equal(frames.length,1)
  await tick()
  assert.deepEqual(observed,[[0,0,1600,1200],[0,0,1200,1200]])
  assert.deepEqual(alerts,['Layout changed',null])
  page.disconnect('Session ended.')
})
