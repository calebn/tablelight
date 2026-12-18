import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {candidate} from '../extension/candidates.mjs'
import {effectTracker,signature,describeMedia,locate} from '../extension/effects.mjs'

test('resource observer and parser accept animated assets and strip query strings',async()=>{
  const source=await readFile(new URL('../extension/collector.mjs',import.meta.url),'utf8')
  const urls=['med.webm','original.mp4','max.gif','med.webp','max.apng','max.png'].map(name=>'https://files.d20.io/images/12/opaque/'+name+'?temporary=1')
  const page=vm.createContext({
    location:new URL('https://app.roll20.net/editor/'),
    performance:{timeOrigin:0,getEntriesByType:()=>[...urls,'https://example.org/max.mp4'].map(name=>({name,startTime:1}))}
  })
  const seen=vm.runInContext(source.slice(source.indexOf('function readArtwork'),source.indexOf('const ui'))+';readArtwork(false,null)',page)
  assert.equal(seen.length,urls.length)
  for(const [name,at] of seen) {
    assert.ok(!name.includes('?'))
    assert.equal(candidate(name,at).url,name.replace('/med.','/max.'))
  }
})

test('only visual matches create time and position evidence, including delayed downloads and repeated uses',()=>{
  const entries=[]
  const tracker=effectTracker(rows=>entries.push(...rows),()=>{})
  const tile=new Uint8ClampedArray(9*9*4)
  for(let i=0;i<81;i++) tile.set([i*53%256,i*127%256,255-i*29%256,255],i*4)
  const frame=(x,ms)=>{
    const pixels=new Uint8ClampedArray(80*60*4)
    if(x) for(let y=0;y<9;y++) pixels.set(tile.slice(y*36,(y+1)*36),((y+10)*80+x)*4)
    tracker.observe(pixels,80,60,[8,12,800,600],ms)
  }
  frame(null,0)
  frame(20,1000)
  const asset={id:'images-12',filename:'a'.repeat(64)+'.webm',width:9,height:9}
  tracker.register(asset,[tile])
  tracker.register(asset,[tile])
  frame(null,2000)
  frame(40,3000)
  assert.deepEqual(entries.map(r=>[r.ms,r.boxXYWH,r.frame]),[[1000,[200,100,90,90],'frames/1000.webp'],[3000,[400,100,90,90],'frames/3000.webp']])
  assert.equal(signature(tile.fill(255)),undefined)
  assert.equal(signature(tile.fill(0)),undefined)
})

test('native capture is the default and there is no recorder or video export',async()=>{
  const read=name=>readFile(new URL('../extension/'+name,import.meta.url),'utf8')
  const script=await read('capture.js')
  assert.match(script,/getItem\('captureSizeV2'\)==='compact'/)
  assert.doesNotMatch(script+await read('capture.html')+await read('collector.mjs'),/MediaRecorder|captureStream|sessionVideo|Short video|Save video/)
})

test('metadata probe for animated WebP preserves the input',async()=>{
  globalThis.createImageBitmap=async()=>({width:45,height:32,close(){}})
  const bytes=new Uint8Array(32)
  bytes.set([86,80,56,88],12)
  bytes[20]=2
  assert.equal((await describeMedia(new Blob([bytes]),'webp',false)).animated,true)
  bytes[20]=0
  assert.equal((await describeMedia(new Blob([bytes]),'webp',false)).animated,false)
})


test('scaled artwork is localized on a larger board with duplicate placements',()=>{
  const tile=new Uint8ClampedArray(9*9*4)
  const pixels=new Uint8ClampedArray(160*110*4)
  for(let i=0;i<81;i++) {
    const rgb=[i*53%256,i*127%256,255-i*29%256,255]
    tile.set(rgb,4*i)
    for(const left of [20,90]) {
      for(let y=0;y<5;y++) for(let x=0;x<5;x++) {
        pixels.set(rgb,4*((20+Math.floor(i/9)*5+y)*160+left+i%9*5+x))
      }
    }
  }
  const result=locate(signature(tile),1,{pixels,width:160,height:110,crop:[0,0,160,110]})
  assert.deepEqual(result.map(hit=>hit.box),[[20,20,45,45],[90,20,45,45]])
})

test('worker drains observations before session close and starts only for animation',async t=>{
  const {Worker}=await import('node:worker_threads')
  const {observeEffects}=await import('../extension/effects.mjs')
  const events=[], gaps=[]
  let starts=0
  const original=globalThis.Worker
  t.after(()=>{globalThis.Worker=original})
  globalThis.Worker=class {
    constructor(url) {
      starts++
      const code=`
        import {parentPort} from 'node:worker_threads'
        globalThis.self=globalThis
        globalThis.postMessage=value=>parentPort.postMessage(value)
        await import(${JSON.stringify(url.href)})
        parentPort.on('message',data=>self.onmessage({data}))
      `
      this.thread=new Worker(new URL('data:text/javascript,'+encodeURIComponent(code)))
      this.thread.on('message',data=>this.onmessage({data}))
      this.thread.on('error',error=>this.onerror(error))
      t.after(()=>this.terminate())
    }
    postMessage(msg){this.thread.postMessage(msg)}
    terminate(){return this.thread.terminate()}
  }
  const tracker=observeEffects({effects:async rows=>events.push(...rows)},()=>{},reason=>gaps.push(reason))
  const tile=new Uint8ClampedArray(324)
  for(let i=0;i<81;i++) tile.set([i*53%256,i*127%256,255-i*29%256,255],i*4)
  tracker.observe(tile,9,9,[0,0,90,90],10)
  assert.equal(starts,0)
  tracker.register({id:'images-1',filename:'a'.repeat(64)+'.gif',width:45,height:45},[tile])
  tracker.observe(tile,9,9,[0,0,90,90],900)
  await tracker.finish()
  assert.equal(starts,1)
  assert.deepEqual(gaps,[])
  assert.deepEqual(events.map(r=>r.ms),[10,900])
})

test('video signatures average each block instead of sampling one pixel',async t=>{
  const original={document:globalThis.document,OffscreenCanvas:globalThis.OffscreenCanvas}
  t.after(()=>Object.assign(globalThis,original))
  globalThis.document={createElement:()=>({
    videoWidth:108,videoHeight:108,removeAttribute(){},load(){},
    set src(value){queueMicrotask(()=>this.onloadeddata())}
  })}
  globalThis.OffscreenCanvas=class {
    constructor(width,height){this.width=width;this.height=height}
    getContext(){return this}
    drawImage(){}
    getImageData(){
      const data=new Uint8ClampedArray(this.width*this.height*4)
      for(let y=0;y<this.height;y++) for(let x=0;x<this.width;x++){
        data.set([x%2?200:0,Math.floor(x/8),Math.floor(y/8),255],4*(y*this.width+x))
      }
      return {data}
    }
  }
  const {templates}=await describeMedia(new Blob(['clip']),'webm',true)
  assert.deepEqual([...templates[0].slice(0,4)],[100,0,0,255])
  assert.deepEqual([...templates[0].slice(-4)],[100,8,8,255])
})
