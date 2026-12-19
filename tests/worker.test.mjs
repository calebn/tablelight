import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'

const script=await readFile(new URL('../extension/worker.js',import.meta.url),'utf8')
const editor={id:7,windowId:21,url:'https://app.roll20.net/editor/'}

async function open(tab,firefox,allow=true) {
  const requests=[],pages=[]
  let click
  const api={
    action:{onClicked:{addListener(fn){click=fn}}},
    runtime:{getURL:path=>'extension://test/'+path},
    tabs:{create:async page=>pages.push({...page})}
  }
  if (firefox) {
    api.runtime.getBrowserInfo=()=>({})
    api.permissions={request:async permission=>{
      requests.push(...permission.origins)
      return allow
    }}
  }
  vm.runInNewContext(script,{URL,[firefox?'browser':'chrome']:api})
  await click(tab)
  return {requests,pages}
}

test('Firefox only asks for screenshot permission from the game tab',async()=>{
  const game=await open(editor,true)
  assert.deepEqual(game.requests,['<all_urls>'])
  assert.deepEqual(game.pages,[{windowId:21,url:'extension://test/capture.html#7'}])
  const denied=await open(editor,true,false)
  assert.deepEqual(denied.requests,['<all_urls>'])
  assert.deepEqual(denied.pages,[{windowId:21,url:'extension://test/capture.html?permission=denied'}])
  const other=await open({...editor,url:'https://example.com/'},true)
  assert.deepEqual(other.requests,[])
  assert.deepEqual(other.pages,[{windowId:21,url:'extension://test/capture.html'}])
})

test('Chrome opens the game capture page without requesting extra permissions',async()=>{
  const {requests,pages}=await open(editor,false)
  assert.deepEqual(requests,[])
  assert.deepEqual(pages,[{windowId:21,url:'extension://test/capture.html#7'}])
})
