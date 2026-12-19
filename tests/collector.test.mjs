import test from 'node:test'
import assert from 'node:assert/strict'

test('Firefox manual and session capture both save via downloads and report the destination',async()=>{
  const writes=new Map(), injections=[], elements=new Map()
  let id=0, ready=false
  const ui=key=>{
    if (!elements.has(key)) elements.set(key,{textContent:'',disabled:false,value:''})
    return elements.get(key)
  }
  const event={addListener(){},removeListener(){}}
  Object.assign(globalThis,{
    location:{search:''}, document:{getElementById:ui},
    window:{addEventListener(){},showDirectoryPicker(){throw Error('Unexpected folder picker')}},
    targetTabId:7, mode:'setup',crop:[0,0,800,600],
    captureReady:()=>ready,disconnect:()=>{ready=false},
    startSessionMap:()=>true,
    browser:{
      runtime:{getBrowserInfo(){}},
      tabs:{onUpdated:event,onRemoved:event},
      scripting:{executeScript:async options=>{
        assert.equal(options.target.tabId,7)
        assert.equal('injectImmediately' in options,false)
        injections.push(options.func.name)
        const result=options.func.name==='readChat'?{ready:true,messages:[]}:
          [['https://files.d20.io/images/123/key/max.jpg',new Date().toISOString()]]
        return [{result}]
      }},
      downloads:{
        onChanged:event,search:async({id})=>[{id,state:'complete'}],
        download:async({filename,url})=>{
          const blob=await (await fetch(url)).blob()
          writes.set(filename,await blob.text())
          return ++id
        }
      }
    },
    createImageBitmap:async()=>({width:20,height:10,close(){}})
  })
  const fetchBlob=globalThis.fetch
  globalThis.fetch=async url=>url.startsWith('https://files.d20.io')?new Response('image'):fetchBlob(url)
  await import('../extension/collector.mjs')
  async function until(check) {
    const timeout=Date.now()+2000
    while (!check() && Date.now()<timeout) await new Promise(resolve=>setTimeout(resolve,10))
    assert.ok(check(),'expected capture write to complete')
  }

  ui('wanted').value='images-123'
  await ui('collect').onclick()
  try {
    await until(()=>ui('assetreport').textContent.includes('saved 20×10'))
    const manual=Array.from(writes.keys()).find(name=>name.endsWith('/assets.json'))
    assert.match(manual,/^Tablelight\/[\w-]+\/assets\.json$/)
    assert.match(ui('assetreport').textContent,/Downloads\/Tablelight\//)
  } finally {
    ui('endwatch').onclick()
  }

  ready=true
  await ui('sessionStart').onclick()
  try {
    await until(()=>ui('progress').textContent.includes('Downloads/Tablelight/'))
    assert.ok(injections.includes('readChat'))
  } finally {
    await ui('sessionEnd').onclick()
  }
  const session=Array.from(writes.keys()).find(name=>name.endsWith('/session.json'))
  assert.match(session,/^Tablelight\/[\w-]+\/Tablelight-[\w-]+\/session\.json$/)
  assert.ok(JSON.parse(writes.get(session)).ended)
  assert.equal(ui('state').textContent,'Stopped')
})
