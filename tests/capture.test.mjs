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
