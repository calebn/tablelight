import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readChat} from '../extension/chat.mjs'

const alphabet = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz'
const start = Date.parse('2026-01-01T01:00:00Z')
const started = new Date(start).toISOString()

function message(ms, text, hidden=false) {
  const id = ms===null ? null : Array.from({length:8},(_,i)=>
    alphabet[Math.floor((start+ms)/64**(7-i))%64]).join('')+'------------'
  return {
    nodeType:1,
    matches:selector=>selector==='.message'||(hidden && selector.includes('.whisper')),
    closest:()=>null, getAttribute:()=>id,
    querySelector:selector=>selector==='.by'?{textContent:'Raven:'}:null,
    cloneNode:()=>({textContent:text,querySelectorAll:()=>[]})
  }
}

function load(rows) {
  delete globalThis.__tablelightChat
  globalThis.location = new URL('https://app.roll20.net/editor/')
  const records=[]
  globalThis.MutationObserver=class {
    observe(){}
    disconnect(){}
    takeRecords(){return records.splice(0)}
  }
  const content={isConnected:true,querySelectorAll:()=>rows}
  globalThis.document={querySelector:()=>content}
  return addedNodes=>records.push({target:content,addedNodes,nextSibling:rows[0]})
}

test('rejects a delayed history batch and undated tips while retaining new public chat until acknowledged',()=>{
  const append=load([message(-1,'old')])
  assert.deepEqual(readChat('start',started),{ready:true,messages:[]})
  append([...Array.from({length:82},(_,i)=>message(-1000-i,'old')),message(null,'Chat Tips'),message(42,'hello'),message(43,'secret',true)])
  const batch=readChat('poll',started).messages
  assert.equal(batch.length,1)
  assert.equal(batch[0].speaker,'Raven')
  assert.equal(batch[0].text,'hello')
  assert.equal(batch[0].ms,42)
  assert.equal(batch[0].at,'2026-01-01T01:00:00.042Z')
  assert.deepEqual(readChat('poll',started).messages,batch)
  assert.deepEqual(readChat('stop',started,[batch[0].id]).messages,[])
})

test('recovers messages sent during reload and ignores old, undated, private and repeated rows',()=>{
  load([message(-1,'before'),message(0,'start')])
  assert.deepEqual(readChat('start',started).messages.map(m=>m.ms),[0])
  const append=load([message(-1,'old'),message(50,'during reload'),message(51,'whisper',true)])
  assert.deepEqual(readChat('poll',started).messages.map(m=>m.ms),[50])
  append([message(-2,'older'),message(null,'tips'),message(50,'duplicate'),message(60,'after reload')])
  assert.deepEqual(readChat('stop',started).messages.map(m=>m.ms),[50,60])
})
