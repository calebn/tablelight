import {test} from 'node:test'
import assert from 'node:assert/strict'
import {firefoxDirectory} from '../extension/firefox-storage.mjs'
import {createSession,writeFile} from '../extension/session.mjs'

function browserDownloads(t) {
  const listeners=new Set(), items=new Map(), writes=new Map(), requests=[]
  let sequence=0
  const terminal=(id,state,error)=>{
    Object.assign(items.get(id),{state,error})
    for (const listener of [...listeners]) listener({id,state:{current:state},error:{current:error}})
  }
  let next='complete'
  const downloads={
    onChanged:{addListener:listener=>listeners.add(listener),removeListener:listener=>listeners.delete(listener)},
    search:async ({id})=>items.has(id)?[{...items.get(id)}]:[],
    async download(options) {
      const id=++sequence
      requests.push({...options,id})
      items.set(id,{id,state:'in_progress',exists:true})
      const state=next
      next='complete'
      if (state==='reject') throw Error('Download failed')
      if (state==='complete') {
        const data=await (await fetch(options.url)).arrayBuffer()
        writes.set(options.filename,Buffer.from(data))
        terminal(id,'complete')
      }
      return id
    }
  }
  const browserBefore=globalThis.browser
  globalThis.browser={downloads}
  t.after(()=>{globalThis.browser=browserBefore})
  return {writes,requests,items,listeners,setNext:state=>{next=state},terminal}
}

const path=(folder,name)=>folder.path+'/'+name

async function readUrl(url) {
  return (await fetch(url)).text()
}

test('Firefox sessions download into a fresh folder and maintain split logs',async t=>{
  const {writes,requests,listeners}=browserDownloads(t)
  const root=await firefoxDirectory()
  const other=await firefoxDirectory()
  assert.match(root.path,/^Tablelight\/[a-f0-9-]{36}$/)
  assert.notEqual(root.path,other.path)
  const session=await createSession(root)
  const {folder}=session
  assert.ok(folder.path.startsWith(root.path+'/Tablelight-'))
  const messages=Array.from({length:256},(_,i)=>({id:String(i),text:'roll'}))
  await session.chat(messages)
  await session.chat([{id:'256',text:'next'}])
  await session.chat([{id:'257',text:'following'}])
  await session.frame({ms:0,reason:'Opening'},new Blob(['frame']))
  await session.frame({ms:100,reason:'No change'},null)
  await session.close(new Date().toISOString())
  const rows=name=>writes.get(path(folder,name)).toString().trim().split('\n').map(JSON.parse)
  assert.deepEqual(rows('chat.jsonl'),messages)
  assert.deepEqual(rows('chat-000001.jsonl').map(row=>row.id),['256','257'])
  assert.deepEqual(rows('timeline.jsonl').map(row=>row.frame),['frames/0.webp','frames/0.webp'])
  assert.equal(writes.get(path(folder,'frames/0.webp')).toString(),'frame')
  assert.ok(JSON.parse(writes.get(path(folder,'session.json'))).ended)
  await assert.rejects(()=>folder.getFileHandle('chat.jsonl'),{name:'NotFoundError'})
  const current=await (await folder.getFileHandle('chat-000001.jsonl')).getFile()
  assert.equal(await current.text(),writes.get(path(folder,'chat-000001.jsonl')).toString())
  for (const {filename,saveAs,conflictAction,url} of requests) {
    assert.ok(filename.startsWith(root.path+'/'))
    assert.equal(saveAs,false)
    assert.equal(conflictAction,'overwrite')
    await assert.rejects(()=>fetch(url))
  }
  assert.equal(listeners.size,0)
})

test('asset bytes are downloaded once and only digest metadata remains readable',async t=>{
  const {writes,items,requests}=browserDownloads(t)
  const folder=await firefoxDirectory()
  const sha256='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  const filename=sha256+'.png'
  await writeFile(folder,filename,new Blob(['abc']))
  assert.equal(writes.get(path(folder,filename)).toString(),'abc')
  const handle=await folder.getFileHandle(filename)
  assert.deepEqual(await handle.getFile(),{size:3,sha256})
  items.get(requests[0].id).exists=false
  await assert.rejects(()=>handle.getFile(),{name:'NotFoundError'})
  await assert.rejects(()=>folder.getFileHandle('../escape',{create:true}),TypeError)
})

test('download close waits for its own completion, and interruptions permit retry',async t=>{
  const {requests,listeners,setNext,terminal}=browserDownloads(t)
  const folder=await firefoxDirectory()
  await writeFile(folder,'timeline.jsonl','first\n')
  setNext('pending')
  const writing=writeFile(folder,'timeline.jsonl','second\n',true)
  await new Promise(resolve=>setImmediate(resolve))
  const {id,url}=requests.at(-1)
  assert.equal(await readUrl(url),'first\nsecond\n')
  let settled=false
  const observed=writing.then(()=>{settled=true},()=>{settled=true})
  terminal(requests[0].id,'complete')
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(settled,false)
  terminal(id,'interrupted','USER_CANCELED')
  await assert.rejects(writing,/USER_CANCELED/)
  await observed
  await assert.rejects(()=>fetch(url))
  assert.equal(listeners.size,0)
  assert.equal(await (await (await folder.getFileHandle('timeline.jsonl')).getFile()).text(),'first\n')
  setNext('reject')
  await assert.rejects(()=>writeFile(folder,'timeline.jsonl','second\n',true),/Download failed/)
  await assert.rejects(()=>fetch(requests.at(-1).url))
  setNext('pending')
  const retry=writeFile(folder,'timeline.jsonl','second\n',true)
  await new Promise(resolve=>setImmediate(resolve))
  const pending=requests.at(-1)
  assert.equal(await readUrl(pending.url),'first\nsecond\n')
  terminal(pending.id,'complete')
  await retry
  assert.equal(await (await (await folder.getFileHandle('timeline.jsonl')).getFile()).text(),'first\nsecond\n')
  await assert.rejects(()=>fetch(pending.url))
  assert.equal(listeners.size,0)
})
