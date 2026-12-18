import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, mkdir, readdir, rm, readFile, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createSession} from '../extension/session.mjs'
import {readChat} from '../extension/chat.mjs'

function directory(path) {
  return {
    path,
    async getDirectoryHandle(name) {
      const child=join(path,name)
      await mkdir(child)
      return directory(child)
    },
    async getFileHandle(name) {
      const file=join(path,name)
      return {
        async getFile(){return new Blob([await readFile(file)])},
        async createWritable({keepExistingData}) {
          const prefix=keepExistingData?await readFile(file):Buffer.alloc(0)
          let bytes
          return {
            seek(offset){assert.equal(offset,prefix.length)},
            async write(data){bytes=Buffer.from(await new Blob([prefix,data]).arrayBuffer())},
            close(){return writeFile(file,bytes)},
            abort(){}
          }
        }
      }
    }
  }
}

test('chat survives pane replacement and stop retries, and reuses one saved map frame',async t=>{
  const root=await mkdtemp(join(tmpdir(),'tablelight-test-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const session=await createSession(directory(root))
  const alphabet='-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz'
  const prefix=Array.from({length:8},(_,i)=>alphabet[Math.floor(Date.parse(session.started)/64**(7-i))%64]).join('')
  const id=n=>prefix+n.padStart(12,'-')
  const records=[]
  globalThis.location=new URL('https://app.roll20.net/editor/')
  globalThis.MutationObserver=class {
    observe(){}
    disconnect(){}
    takeRecords(){return records.splice(0)}
  }
  const pane={isConnected:true,querySelectorAll:()=>[]}
  globalThis.document={querySelector:()=>pane}
  const row=(n,text,hidden=false)=>({
    nodeType:1, matches:s=>s==='.message'||(hidden&&s.includes('.whisper')),
    closest:()=>null,getAttribute:()=>id(n),querySelector:()=>null,
    cloneNode:()=>({textContent:text,querySelectorAll:()=>[]})
  })
  readChat('start',session.started)
  records.push({addedNodes:[row('1','Roll\u2028seventeen'),row('2','private',true)]})
  const initial=readChat('poll',session.started).messages
  pane.isConnected=false
  globalThis.document={querySelector:()=>({isConnected:true,querySelectorAll:()=>[row('1','duplicate'),row('3','Hit')]})}
  const batch=readChat('poll',session.started).messages
  assert.deepEqual(batch.map(m=>m.id),[id('1'),id('3')])
  assert.equal(batch[0].ms,Date.parse(batch[0].at)-Date.parse(session.started))
  const final=readChat('stop',session.started).messages
  assert.deepEqual(readChat('stop',session.started).messages,final)
  await Promise.all([session.chat(initial),session.chat(final),session.frame({ms:0,reason:'Opening'},Promise.resolve(new Blob(['frame']))),session.frame({ms:1000,reason:'Closing'},null)])
  assert.equal(readChat('stop',session.started,[id('1'),id('3')]).messages.length,0)
  await session.close(new Date().toISOString())
  const folder=session.folder.path
  const chat=await rows(folder,'chat.jsonl')
  assert.deepEqual(chat.map(row=>row.id),[id('1'),id('3')])
  assert.match(chat[0].text,/Roll\sseventeen/)
  assert.equal(chat[1].text,'Hit')
  const timeline=await rows(folder,'timeline.jsonl')
  assert.deepEqual(timeline.map(row=>row.frame),['frames/0.webp','frames/0.webp'])
  assert.equal(await readFile(join(folder,'frames/0.webp'),'utf8'),'frame')
})

async function rows(folder,file) {
  return (await readFile(join(folder,file),'utf8')).trim().split('\n').map(JSON.parse)
}

test('eight hours of event offsets, split logs and deduplication',async t=>{
  const root=await mkdtemp(join(tmpdir(),'tablelight-duration-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const session=await createSession(directory(root))
  for(let minute=0;minute<=480;minute++){
    const ms=minute*60000
    const messages=Array.from({length:6},(_,i)=>({id:minute+'-'+i,ms:ms+i,text:'roll-'+minute+'-'+i}))
    await session.chat(messages)
    await session.chat(messages)
    await session.frame({ms,reason:'Change'},Promise.resolve(new Blob(['sample'])))
  }
  await session.close(new Date(Date.parse(session.started)+8*3600000).toISOString())
  const folder=session.folder.path
  assert.equal(session.counts.messages,2886)
  assert.equal(session.counts.frames,481)
  assert.equal((await readFile(join(folder,'timeline.jsonl'),'utf8')).trim().split('\n').length,256)
  assert.match(await readFile(join(folder,'timeline-000001.jsonl'),'utf8'),/28800000.webp/)
  const files=(await readdir(folder)).filter(name=>/^chat(-\d+)?\.jsonl$/.test(name))
  const messages=(await Promise.all(files.map(file=>rows(folder,file)))).flat()
  assert.equal(messages.length,2886)
  assert.equal(new Set(messages.map(row=>row.id)).size,2886)
  assert.equal(messages.find(row=>row.id==='480-5').ms,28800005)
  const metadata=JSON.parse(await readFile(join(folder,'session.json'),'utf8'))
  assert.equal(Date.parse(metadata.ended)-Date.parse(metadata.started),28800000)
})
