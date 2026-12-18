import test from 'node:test'
import assert from 'node:assert/strict'
import {sessionVideo} from '../extension/video.mjs'

test('eight hours rotate into independently closed parts and flush the last chunk',async t=>{
  let now=0,recorder,stopped=false
  t.mock.method(Date,'now',()=>now)
  const parts=new Map()
  const failures=[]
  globalThis.document={createElement:()=>({
    getContext:()=>({fillRect(){},drawImage(){}}),
    captureStream:()=>({getTracks:()=>[{stop(){stopped=true}}]})
  })}
  globalThis.MediaRecorder=class {
    start(){this.state='recording';recorder=this}
    stop(){
      this.state='inactive'
      this.ondataavailable({data:new Blob(['end'])})
      this.onstop()
    }
  }
  const folder={async getFileHandle(name){
    return {async createWritable(){
      const output=[]
      return {
        async write(data){output.push(await data.text())},
        async close(){parts.set(name,output.join(''))}
      }
    }}
  }}
  const movie=sessionVideo(folder,new Date(0).toISOString(),error=>failures.push(error))
  movie.draw({width:1920,height:1080})
  for(let n=1;n<=96;n++){
    now=n*300000
    recorder.ondataavailable({data:new Blob(['data'])})
  }
  now+=1000
  await movie.close()
  assert.deepEqual(failures,[])
  assert.equal(parts.size,97)
  assert.equal(parts.get('map-0.webm'),'dataend')
  assert.equal(parts.get('map-28800000.webm'),'end')
  assert.equal(stopped,true)
})
